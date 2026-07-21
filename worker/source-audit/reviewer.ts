import { parseJSON, parseJSONC, parseTOML } from "confbox";
import type { SourceFileRecord } from "../audit/repository";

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

type SourceAIOptions = { accountId: string; accessToken: string; model: string };

export async function reviewSource(files: SourceFileRecord[], aiOptions?: SourceAIOptions): Promise<SourceFindingInput[]> {
  const deterministicFindings = deterministicReviewSource(files);
  if (!aiOptions || !files.length) return deterministicFindings;
  try {
    return dedupeFindings([...deterministicFindings, ...(await aiReviewSource(files, aiOptions))]);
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
  return parseAIFindings(data).map((finding) => ({ ...finding, evidence: { model: options.model, api: `/accounts/${options.accountId}/ai/run/${options.model}`, ...finding.evidence } })).slice(0, 8);
}

function buildAIPrompt(files: SourceFileRecord[]) {
  const snippets = files
    .sort((a, b) => pathPriorityForPrompt(a.path) - pathPriorityForPrompt(b.path))
    .slice(0, 35)
    .map((file) => `--- ${file.path} (${file.size} bytes) ---\n${file.content.slice(0, 6000)}`)
    .join("\n\n");
  return `Review this Cloudflare application source upload. Evaluate exactly these areas:\n1. costs can be optimized\n2. whether the app uses the right Cloudflare primitives\n3. whether the application is secure\n\nReturn JSON with this shape only:\n{"findings":[{"severity":"critical|high|medium|low|info","category":"cost|architecture|security|observability|deployment|maintainability","filePath":"optional file path","title":"short title","description":"specific evidence-backed description","evidence":{"files":["path"]},"recommendation":"concrete remediation"}]}\n\nSource files:\n${snippets}`;
}

function parseAIFindings(response: unknown): SourceFindingInput[] {
  const text = responseText(response);
  const parsed = JSON.parse(extractJson(text)) as { findings?: unknown[] };
  return (parsed.findings ?? []).map(normalizeAIFinding).filter((finding): finding is SourceFindingInput => Boolean(finding));
}

function responseText(response: unknown) {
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
