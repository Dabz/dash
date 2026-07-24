import { parseJSON, parseJSONC, parseTOML } from "confbox";
import type { SourceFileRecord } from "../audit/repository";
import { getCloudflareBestPractices } from "./best-practices";

type SourceFindingInput = {
  severity: string;
  category: string;
  filePath?: string;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  recommendation: string;
};

type WranglerConfig = Record<string, unknown> & {
  compatibility_date?: string;
  observability?: unknown;
};

type SourceAIOptions = { accountId: string; accessToken: string; model: string; onProgress?: (message: string, progress?: number) => Promise<void>; isCancelled?: () => Promise<boolean> };

type AIMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; function_call?: { name: string; arguments: string } | null }
  | { role: "tool"; content: string; tool_call_id: string }
  | { role: "function"; content: string; name: string };

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

const GLM_5_2_MODEL = "@cf/zai-org/glm-5.2";
const MAX_AGENT_TURNS = 8;
const MAX_TOOL_CALLS_PER_TURN = 4;
const MAX_TOOL_RESPONSE_BYTES = 24 * 1024;
const MAX_INITIAL_WRANGLER_BYTES = 16 * 1024;

export async function reviewSource(files: SourceFileRecord[], aiOptions?: SourceAIOptions): Promise<SourceFindingInput[]> {
  const deterministicFindings = deterministicReviewSource(files);
  if (!aiOptions || !files.length) return deterministicFindings;
  try {
    const aiFindings = aiOptions.model === GLM_5_2_MODEL ? await aiReviewSourceAgentic(files, deterministicFindings, aiOptions) : await aiReviewSource(files, aiOptions);
    return dedupeFindings([...deterministicFindings, ...aiFindings]);
  } catch (error) {
    return [...deterministicFindings, { severity: "info", category: "architecture", title: "AI source review could not be completed", description: error instanceof Error ? error.message : "Workers AI did not return a usable source review.", evidence: { model: aiOptions.model, api: `/accounts/${aiOptions.accountId}/ai/run/${aiOptions.model}` }, recommendation: "Review deterministic findings and retry the source audit if AI-assisted recommendations are required." }];
  }
}

function deterministicReviewSource(files: SourceFileRecord[]): SourceFindingInput[] {
  const findings: SourceFindingInput[] = [];
  const wrangler = files.find((file) => /wrangler\.(jsonc|json|toml)$/.test(file.path));
  if (!wrangler) {
    findings.push({ severity: "medium", category: "deployment", title: "Wrangler configuration was not found", description: "DashDoctor could not find a Wrangler configuration file in the uploaded source, so deployment architecture could not be fully validated.", evidence: { searchedFiles: files.length }, recommendation: "Include wrangler.jsonc, wrangler.json, or wrangler.toml with source uploads so deployment bindings, compatibility settings, and observability can be reviewed." });
  } else {
    checkWrangler(wrangler, findings);
  }

  for (const file of files) {
    if (looksLikeSecret(file.content)) findings.push({ severity: "high", category: "security", filePath: file.path, title: "Source may contain plaintext secrets", description: "The uploaded source contains values that look like API tokens, private keys, or hardcoded secrets.", evidence: { file: file.path }, recommendation: "Move secrets to Cloudflare secrets or Secrets Store and rotate any value that may have been committed." });
    if (/api\.cloudflare\.com\/client\/v4/.test(file.content)) findings.push({ severity: "medium", category: "architecture", filePath: file.path, title: "Runtime code calls Cloudflare REST API directly", description: "Application runtime code appears to call the Cloudflare REST API directly. For platform resources available as bindings, this can increase token exposure and latency.", evidence: { file: file.path }, recommendation: "Prefer Worker bindings for D1, KV, R2, Queues, AI, Vectorize, Durable Objects, and service-to-service communication where possible." });
  }

  if (!files.some((file) => /\.(test|spec)\.(ts|tsx|js|jsx)$/.test(file.path))) findings.push({ severity: "low", category: "maintainability", title: "No test files were detected in source upload", description: "No test/spec files were found in the uploaded source sample.", evidence: { filesReviewed: files.length }, recommendation: "Add automated tests for application-critical routing, bindings, and failure paths before relying on audit recommendations alone." });
  return findings;
}

async function aiReviewSource(files: SourceFileRecord[], options: SourceAIOptions): Promise<SourceFindingInput[]> {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${options.accountId}/ai/run/${options.model}`, {
    method: "POST",
    headers: { authorization: `Bearer ${options.accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      response_format: {
        type: "json_object"
      },
      messages: [
        { role: "system", content: "You are a Cloudflare architecture reviewer. Return only compact JSON. Focus on architecture, cost, primitive selection, and security. Do not report ordinary code style or lint issues." },
        { role: "user", content: buildAIPrompt(files) },
    ],
    }),
  });
  const data = await response.json() as unknown;
  if (!response.ok) throw new Error(`Cloudflare AI REST API failed: ${response.status}`);
  assertSuccessfulAIResponse(data);
  return parseAIFindings(data).map((finding) => ({ ...finding, evidence: { model: options.model, api: `/accounts/${options.accountId}/ai/run/${options.model}`, ...finding.evidence } })).slice(0, 8);
}

async function aiReviewSourceAgentic(files: SourceFileRecord[], deterministicFindings: SourceFindingInput[], options: SourceAIOptions): Promise<SourceFindingInput[]> {
  await options.onProgress?.("Preparing source audit context", 30);
  const messages: AIMessage[] = [
    { role: "system", content: buildAgentSystemPrompt() },
    { role: "user", content: buildAgentInitialPrompt(files, deterministicFindings) },
  ];

  for (let turn = 0; turn < MAX_AGENT_TURNS; turn++) {
    if (await options.isCancelled?.()) return [];
    await options.onProgress?.(turn === 0 ? "Reviewing Wrangler configuration" : "Inspecting selected source files", 35 + turn * 5);
    const assistant = await callWorkersAIForAssistant(options, {
      messages,
      tools: sourceAuditTools(),
      tool_choice: "auto",
      parallel_tool_calls: true,
      temperature: 0.2,
      max_completion_tokens: 4096,
      chat_template_kwargs: { enable_thinking: true, clear_thinking: false },
    });
    messages.push(assistant);
    const toolCalls = normalizeToolCalls(assistant).slice(0, MAX_TOOL_CALLS_PER_TURN);
    if (!toolCalls.length) break;
    await options.onProgress?.(toolCalls.some((call) => call.function.name === "get_cloudflare_best_practices") ? "Loading Cloudflare best practices" : "Reading source files", 40 + turn * 5);
    for (const toolCall of toolCalls) {
      messages.push({ role: "tool", tool_call_id: toolCall.id, content: limitToolResponse(JSON.stringify(executeSourceAuditTool(toolCall, files))) });
    }
  }

  if (await options.isCancelled?.()) return [];
  await options.onProgress?.("Finalizing source findings", 82);
  messages.push({ role: "user", content: "Return final findings now. Return only JSON matching the requested schema. Do not call tools. Omit speculative findings that are not supported by the files or best-practice material you inspected." });
  const response = await callWorkersAI(options, {
    response_format: { type: "json_object" },
    messages,
    tool_choice: "none",
    temperature: 0.1,
    max_completion_tokens: 4096,
    chat_template_kwargs: { enable_thinking: true, clear_thinking: false },
  });
  return parseAIFindings(response).map((finding) => ({ ...finding, evidence: { model: options.model, api: `/accounts/${options.accountId}/ai/run/${options.model}`, ...finding.evidence } })).slice(0, 8);
}

async function callWorkersAIForAssistant(options: SourceAIOptions, body: Record<string, unknown>): Promise<Extract<AIMessage, { role: "assistant" }>> {
  const data = await callWorkersAI(options, body);
  return extractAssistantMessage(data);
}

async function callWorkersAI(options: SourceAIOptions, body: Record<string, unknown>) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${options.accountId}/ai/run/${options.model}`, {
    method: "POST",
    headers: { authorization: `Bearer ${options.accessToken}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json() as unknown;
  if (!response.ok) throw new Error(`Cloudflare AI REST API failed: ${response.status}`);
  assertSuccessfulAIResponse(data);
  return data;
}

function buildAgentSystemPrompt() {
  const currentDate = currentISODate();
  return `You are a Cloudflare architecture source audit agent. Return only compact JSON in the final answer.
Current date: ${currentDate}. Use this date when judging whether Workers compatibility_date values are current, stale, or in the future.

Scope:
- Focus on Cloudflare architecture, cost, primitive selection, deployment, reliability, observability, and security.
- Do not report ordinary style, lint, naming, refactor, type, or test issues unless they directly prove a Cloudflare platform architecture risk.
- Prefer fewer high-confidence findings over many speculative findings.

Evidence rules:
- Treat Wrangler config files as primary deployment evidence.
- Use read_source_file before making any file-specific finding unless the file content was already supplied in the initial prompt.
- Use get_cloudflare_best_practices before making Cloudflare best-practice recommendations.
- Each finding must include filePath when one file is the primary evidence. Repository-level findings must explain the searched evidence.
- Do not invent files, Cloudflare products, routes, or bindings that are not present in the manifest or inspected content.
- Files named with .chunk-001-of-003 are DashDoctor review chunks from a larger original file. Treat chunk header comments as provenance, not application code.
- For chunked files, use neighboring chunks or search_source_files when context is incomplete. Do not make a finding from a partial chunk unless the evidence is complete in that chunk.

Final JSON shape:
{"findings":[{"severity":"critical|high|medium|low|info","category":"cost|architecture|security|observability|deployment|maintainability|reliability|performance","filePath":"optional file path","title":"short title","description":"specific evidence-backed description","evidence":{"files":["path"],"bestPracticeIds":["id"]},"recommendation":"concrete remediation"}]}`;
}

function buildAgentInitialPrompt(files: SourceFileRecord[], deterministicFindings: SourceFindingInput[]) {
  const currentDate = currentISODate();
  const manifest = files
    .sort((a, b) => pathPriorityForPrompt(a.path) - pathPriorityForPrompt(b.path) || a.path.localeCompare(b.path))
    .map((file) => ({ path: file.path, size: file.size, language: languageForPath(file.path), priority: pathPriorityForPrompt(file.path) }));
  const wranglerFiles = files.filter((file) => isWranglerConfigPath(file.path));
  const wranglerContext = wranglerFiles.length
    ? wranglerFiles.map((file) => `--- ${file.path} (${file.size} bytes) ---\n${file.content.slice(0, MAX_INITIAL_WRANGLER_BYTES)}`).join("\n\n")
    : "No wrangler.jsonc, wrangler.json, or wrangler.toml file was included in the upload.";
  return `Review this Cloudflare application source upload. Current date: ${currentDate}. Evaluate exactly these areas:
1. costs can be optimized
2. whether the app uses the right Cloudflare primitives
3. whether the application is secure, observable, reliable, and deployable on Cloudflare

Local architecture rubric:
- Find Wrangler configuration files and use them as primary deployment evidence.
- Identify Workers entrypoints, compatibility date, compatibility flags, assets, routes, custom domains, environments, observability, and bindings.
- Identify Cloudflare products in use from config and code: Workers, D1, KV, R2, Queues, Workflows, Durable Objects, Vectorize, Hyperdrive, Workers AI, AI Gateway, and service bindings.
- Prefer bindings over direct Cloudflare REST API calls from application runtime code when possible.
- Check compatibility date strategy, observability/logging configuration, environment separation, and plaintext secrets.

Deterministic findings already identified; avoid duplicate AI findings unless you add materially better evidence:
${JSON.stringify(deterministicFindings.map((finding) => ({ severity: finding.severity, category: finding.category, filePath: finding.filePath, title: finding.title, evidence: finding.evidence })))}

Cloudflare best practices are available through get_cloudflare_best_practices. Request them before making best-practice claims.

Wrangler configuration content included in this first iteration:
${wranglerContext}

Source file manifest:
${JSON.stringify(manifest)}`;
}

function sourceAuditTools() {
  return [
    {
      type: "function",
      function: {
        name: "read_source_file",
        description: "Read a bounded section of one uploaded source file by exact path.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "Exact path from the source file manifest." },
            startLine: { type: "integer", minimum: 1, description: "1-indexed line number to start reading from." },
            maxLines: { type: "integer", minimum: 1, maximum: 200, description: "Maximum number of lines to return." },
          },
          required: ["path"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "search_source_files",
        description: "Search uploaded source files for a case-insensitive literal query and return bounded line snippets.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "Literal text to search for." },
            pathPattern: { type: "string", description: "Optional simple path filter. Supports '*' wildcards." },
            maxResults: { type: "integer", minimum: 1, maximum: 30 },
          },
          required: ["query"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_cloudflare_best_practices",
        description: "Retrieve curated Cloudflare best-practice guidance with source URLs for the requested audit topics and products.",
        parameters: {
          type: "object",
          properties: {
            topics: { type: "array", items: { type: "string" }, description: "Topics such as security, observability, bindings-over-rest, compatibility-date, streaming, background-work, global-state, floating-promises, web-crypto." },
            productHints: { type: "array", items: { type: "string" }, description: "Cloudflare products such as workers, wrangler, d1, kv, r2, durable-objects, queues, workflows, workers-ai, vectorize." },
          },
        },
      },
    },
  ];
}

function executeSourceAuditTool(toolCall: ToolCall, files: SourceFileRecord[]) {
  const args = parseToolArguments(toolCall.function.arguments);
  if (toolCall.function.name === "read_source_file") return readSourceFileTool(files, args);
  if (toolCall.function.name === "search_source_files") return searchSourceFilesTool(files, args);
  if (toolCall.function.name === "get_cloudflare_best_practices") return { practices: getCloudflareBestPractices({ topics: stringArrayArg(args.topics), productHints: stringArrayArg(args.productHints) }) };
  return { error: "unknown_tool", tool: toolCall.function.name };
}

function readSourceFileTool(files: SourceFileRecord[], args: Record<string, unknown>) {
  const path = stringArg(args.path);
  const file = files.find((candidate) => candidate.path === path);
  if (!file) return { error: "file_not_found", path };
  const lines = file.content.split(/\r?\n/);
  const startLine = clampNumber(numberArg(args.startLine, 1), 1, Math.max(lines.length, 1));
  const maxLines = clampNumber(numberArg(args.maxLines, 160), 1, 200);
  const selected = lines.slice(startLine - 1, startLine - 1 + maxLines);
  return { path: file.path, size: file.size, totalLines: lines.length, startLine, endLine: startLine + selected.length - 1, content: selected.map((line, index) => `${startLine + index}: ${line}`).join("\n") };
}

function searchSourceFilesTool(files: SourceFileRecord[], args: Record<string, unknown>) {
  const query = stringArg(args.query).trim();
  if (!query) return { error: "empty_query" };
  const maxResults = clampNumber(numberArg(args.maxResults, 20), 1, 30);
  const pathPattern = typeof args.pathPattern === "string" ? args.pathPattern : undefined;
  const lowerQuery = query.toLowerCase();
  const results: Array<{ path: string; line: number; snippet: string }> = [];
  for (const file of files) {
    if (pathPattern && !matchesSimplePattern(file.path, pathPattern)) continue;
    const lines = file.content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index++) {
      if (!lines[index].toLowerCase().includes(lowerQuery)) continue;
      results.push({ path: file.path, line: index + 1, snippet: lines[index].slice(0, 500) });
      if (results.length >= maxResults) return { query, pathPattern, results };
    }
  }
  return { query, pathPattern, results };
}

function parseToolArguments(rawArguments: string) {
  try {
    const parsed = JSON.parse(rawArguments) as unknown;
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function extractAssistantMessage(response: unknown): Extract<AIMessage, { role: "assistant" }> {
  const data = unwrapAIResult(response);
  if (typeof data === "object" && data !== null) {
    const record = data as Record<string, unknown>;
    if (Array.isArray(record.choices)) {
      const choice = record.choices[0] as Record<string, unknown> | undefined;
      const message = choice?.message;
      if (typeof message === "object" && message !== null) return normalizeAssistantMessage(message as Record<string, unknown>);
    }
    if (record.role === "assistant") return normalizeAssistantMessage(record);
  }
  return { role: "assistant", content: responseText(response) };
}

function normalizeAssistantMessage(message: Record<string, unknown>): Extract<AIMessage, { role: "assistant" }> {
  const content = typeof message.content === "string" ? message.content : null;
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls.map(normalizeToolCall).filter((call): call is ToolCall => Boolean(call)) : undefined;
  const functionCall = typeof message.function_call === "object" && message.function_call !== null ? message.function_call as { name: string; arguments: string } : undefined;
  return { role: "assistant", content, ...(toolCalls?.length ? { tool_calls: toolCalls } : {}), ...(functionCall ? { function_call: functionCall } : {}) };
}

function normalizeToolCalls(message: Extract<AIMessage, { role: "assistant" }>): ToolCall[] {
  if (message.tool_calls?.length) return message.tool_calls;
  if (message.function_call?.name) return [{ id: "legacy_function_call", type: "function", function: { name: message.function_call.name, arguments: message.function_call.arguments ?? "{}" } }];
  return [];
}

function normalizeToolCall(value: unknown): ToolCall | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const fn = record.function;
  if (record.type !== "function" || typeof record.id !== "string" || typeof fn !== "object" || fn === null) return null;
  const functionRecord = fn as Record<string, unknown>;
  if (typeof functionRecord.name !== "string") return null;
  return { id: record.id, type: "function", function: { name: functionRecord.name, arguments: typeof functionRecord.arguments === "string" ? functionRecord.arguments : "{}" } };
}

function unwrapAIResult(response: unknown): unknown {
  if (typeof response === "object" && response !== null && "result" in response) return unwrapAIResult((response as Record<string, unknown>).result);
  return response;
}

function assertSuccessfulAIResponse(response: unknown) {
  if (typeof response !== "object" || response === null) return;
  const data = response as Record<string, unknown>;
  if (data.success !== false) return;
  throw new Error(`Cloudflare AI REST API failed: ${JSON.stringify(data.errors ?? data.messages ?? data)}`);
}

function limitToolResponse(content: string) {
  return content.length <= MAX_TOOL_RESPONSE_BYTES ? content : `${content.slice(0, MAX_TOOL_RESPONSE_BYTES)}...truncated`;
}

function stringArg(value: unknown) {
  return typeof value === "string" ? value : "";
}

function numberArg(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function stringArrayArg(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : undefined;
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function matchesSimplePattern(path: string, pattern: string) {
  const normalizedPath = path.toLowerCase();
  const parts = pattern.toLowerCase().split("*").filter(Boolean);
  let offset = 0;
  for (const part of parts) {
    const index = normalizedPath.indexOf(part, offset);
    if (index < 0) return false;
    offset = index + part.length;
  }
  return true;
}

function isWranglerConfigPath(path: string) {
  return /(^|\/)wrangler\.(jsonc|json|toml)$/.test(path);
}

function languageForPath(path: string) {
  const extension = path.toLowerCase().slice(path.lastIndexOf(".") + 1);
  const languages: Record<string, string> = {
    cjs: "javascript",
    css: "css",
    html: "html",
    js: "javascript",
    json: "json",
    jsonc: "jsonc",
    jsx: "javascript-react",
    md: "markdown",
    mjs: "javascript",
    py: "python",
    toml: "toml",
    ts: "typescript",
    tsx: "typescript-react",
    txt: "text",
    vue: "vue",
    yaml: "yaml",
    yml: "yaml",
  };
  return languages[extension] ?? "text";
}

function buildAIPrompt(files: SourceFileRecord[]) {
  const currentDate = currentISODate();
  const snippets = files
    .sort((a, b) => pathPriorityForPrompt(a.path) - pathPriorityForPrompt(b.path))
    .slice(0, 35)
    .map((file) => `--- ${file.path} (${file.size} bytes) ---\n${file.content.slice(0, 6000)}`)
    .join("\n\n");
  return `Review this Cloudflare application source upload. Current date: ${currentDate}. Use this date when judging whether Workers compatibility_date values are current, stale, or in the future. Evaluate exactly these areas:\n1. costs can be optimized\n2. whether the app uses the right Cloudflare primitives\n3. whether the application is secure\n\nReturn JSON with this shape only:\n{"findings":[{"severity":"critical|high|medium|low|info","category":"cost|architecture|security|observability|deployment|maintainability","filePath":"optional file path","title":"short title","description":"specific evidence-backed description","evidence":{"files":["path"]},"recommendation":"concrete remediation"}]}\n\nSource files:\n${snippets}`;
}

function currentISODate() {
  return new Date().toISOString().slice(0, 10);
}

function parseAIFindings(response: unknown): SourceFindingInput[] {
  const text = responseText(response);
  const parsed = JSON.parse(extractJson(text)) as { findings?: unknown[] };
  return (parsed.findings ?? []).map(normalizeAIFinding).filter((finding): finding is SourceFindingInput => Boolean(finding));
}

function responseText(response: unknown) {
  const unwrapped = unwrapAIResult(response);
  if (unwrapped !== response) return responseText(unwrapped);
  if (typeof response === "string") return response;
  if (typeof response === "object" && response !== null) {
    const data = response as Record<string, unknown>;
    for (const key of ["response", "text", "output_text", "content"]) if (typeof data[key] === "string") return data[key] as string;
    if (Array.isArray(data.choices)) {
      const choice = data.choices[0] as Record<string, unknown> | undefined;
      const message = choice?.message as Record<string, unknown> | undefined;
      if (typeof message?.content === "string") return message.content;
    }
  }
  return JSON.stringify(response);
}

function extractJson(text: string) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  const candidate = fenced ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("AI response did not contain JSON findings");
  return candidate.slice(start, end + 1);
}

function normalizeAIFinding(value: unknown): SourceFindingInput | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.title !== "string" || typeof item.description !== "string" || typeof item.recommendation !== "string") return null;
  return {
    severity: normalizeSeverity(item.severity),
    category: typeof item.category === "string" ? item.category : "architecture",
    filePath: typeof item.filePath === "string" ? item.filePath : undefined,
    title: item.title,
    description: item.description,
    evidence: typeof item.evidence === "object" && item.evidence !== null ? item.evidence as Record<string, unknown> : {},
    recommendation: item.recommendation,
  };
}

function normalizeSeverity(value: unknown) {
  return typeof value === "string" && ["critical", "high", "medium", "low", "info"].includes(value) ? value : "medium";
}

function dedupeFindings(findings: SourceFindingInput[]) {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const key = `${finding.title}:${finding.filePath ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function pathPriorityForPrompt(path: string) {
  if (/(^|\/)wrangler\.(jsonc|json|toml)$/.test(path)) return 0;
  if (/(^|\/)(package\.json|vite\.config\.[jt]s|tsconfig[^/]*\.json)$/.test(path)) return 1;
  if (/(^|\/)(worker|src)\//.test(path)) return 2;
  return 3;
}

function checkWrangler(file: SourceFileRecord, findings: SourceFindingInput[]) {
  const config = parseWranglerConfig(file);
  const compatibilityDate = config?.compatibility_date ?? fallbackCompatibilityDate(file.content);
  if (!compatibilityDate) findings.push({ severity: "medium", category: "deployment", filePath: file.path, title: "Workers compatibility date is missing", description: "The Wrangler configuration does not expose a compatibility date.", evidence: { file: file.path, parser: config ? "confbox" : "fallback" }, recommendation: "Set compatibility_date in Wrangler and update it regularly after testing runtime changes." });
  else if (daysOld(compatibilityDate) > 180) findings.push({ severity: "low", category: "deployment", filePath: file.path, title: "Workers compatibility date is stale", description: "The configured compatibility date is more than 180 days old.", evidence: { compatibilityDate, file: file.path, parser: config ? "confbox" : "fallback" }, recommendation: "Test with a recent compatibility date and update Wrangler during the next release cycle." });
  if (!config?.observability) findings.push({ severity: "medium", category: "observability", filePath: file.path, title: "Worker observability is not configured", description: "The Wrangler configuration does not include an observability section.", evidence: { file: file.path, parser: config ? "confbox" : "fallback" }, recommendation: "Enable Worker observability for production deployments so logs and traces are available during incidents." });
  if (!config || !hasBindings(config)) findings.push({ severity: "low", category: "architecture", filePath: file.path, title: "No Cloudflare resource bindings detected", description: "The Wrangler configuration did not expose platform resource bindings.", evidence: { file: file.path, parser: config ? "confbox" : "fallback" }, recommendation: "Declare platform dependencies as Workers bindings where possible so deployment configuration reflects application architecture." });
}

function parseWranglerConfig(file: SourceFileRecord): WranglerConfig | undefined {
  try {
    if (file.path.endsWith(".jsonc")) return parseJSONC(file.content) as WranglerConfig;
    if (file.path.endsWith(".json")) return parseJSON(file.content) as WranglerConfig;
    if (file.path.endsWith(".toml")) return parseTOML(file.content) as WranglerConfig;
  } catch {
    return undefined;
  }
  return undefined;
}

function fallbackCompatibilityDate(content: string) {
  return /compatibility_date\s*[=:]\s*["']?([0-9]{4}-[0-9]{2}-[0-9]{2})/.exec(content)?.[1];
}

function hasBindings(config: WranglerConfig) {
  const bindingKeys = ["d1_databases", "kv_namespaces", "r2_buckets", "queues", "durable_objects", "vectorize", "ai", "hyperdrive", "services", "workflows"];
  return bindingKeys.some((key) => {
    const value = config[key];
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object" && value !== null) return Object.keys(value).length > 0;
    return Boolean(value);
  });
}

function daysOld(date: string) {
  return (Date.now() - new Date(date).getTime()) / 86_400_000;
}

function looksLikeSecret(content: string) {
  return /(-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|[A-Za-z0-9_]*TOKEN[A-Za-z0-9_]*\s*=\s*["'][A-Za-z0-9_\-.]{24,}|[A-Za-z0-9_]*SECRET[A-Za-z0-9_]*\s*=\s*["'][^"']{16,})/i.test(content);
}
