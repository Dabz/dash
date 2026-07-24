import { storeWorkerSourceSnapshot, type SourceFileRecord } from "../audit/repository";
import { CloudflareApiClient } from "../cloudflare/rest-client";
import type { AppEnv, DiscoveredApplication } from "../types";

const MAX_FILES = 120;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const TEXT_EXTENSIONS = new Set([".astro", ".cjs", ".css", ".html", ".js", ".json", ".jsonc", ".jsx", ".md", ".mjs", ".toml", ".ts", ".tsx", ".txt", ".vue", ".yaml", ".yml"]);

export async function downloadAndStoreWorkerSources(env: AppEnv, token: string, accountId: string, applications: DiscoveredApplication[]) {
  const client = new CloudflareApiClient(token);
  const results: Array<{ applicationId?: string; workerName: string; status: "stored" | "failed"; filesCount?: number; error?: string }> = [];
  for (const application of applications) {
    if (!application.id) continue;
    const workerName = application.primaryWorkerName;
    try {
      const response = await client.getRaw(`/accounts/${accountId}/workers/scripts/${encodeURIComponent(workerName)}`);
      const contentType = response.headers.get("content-type") ?? undefined;
      const text = await response.text();
      const files = filesFromWorkerDownload(text, contentType, workerName);
      if (!files.length) throw new Error("No supported source files were returned by the Workers download API.");
      const snapshot = await storeWorkerSourceSnapshot(env, { accountId, applicationId: application.id, workerName, files, contentType, scriptSizeBytes: text.length });
      results.push({ applicationId: application.id, workerName, status: "stored", filesCount: snapshot.filesCount });
    } catch (error) {
      results.push({ applicationId: application.id, workerName, status: "failed", error: error instanceof Error ? error.message : "Worker source download failed" });
    }
  }
  return results;
}

function filesFromWorkerDownload(body: string, contentType: string | undefined, workerName: string) {
  const boundary = multipartBoundary(contentType, body);
  if (!boundary) return [{ path: `${workerName}.js`, content: trimContent(body), size: body.length }];
  return parseMultipartBody(body, boundary)
    .filter((file) => isTextPath(file.path))
    .sort((a, b) => pathPriority(a.path) - pathPriority(b.path))
    .slice(0, MAX_FILES)
    .map((file) => ({ ...file, content: trimContent(file.content), size: Math.min(file.size, MAX_FILE_BYTES) }));
}

function multipartBoundary(contentType: string | undefined, body: string) {
  const headerBoundary = contentType?.match(/boundary=(?:(?:"([^"]+)")|([^;]+))/i)?.[1] ?? contentType?.match(/boundary=(?:(?:"([^"]+)")|([^;]+))/i)?.[2];
  if (headerBoundary) return headerBoundary.trim();
  const firstLine = body.split(/\r?\n/, 1)[0];
  return firstLine.startsWith("--") ? firstLine.slice(2).trim() : "";
}

function parseMultipartBody(body: string, boundary: string): SourceFileRecord[] {
  const delimiter = `--${boundary}`;
  const parts = body.split(delimiter);
  const files: SourceFileRecord[] = [];
  for (const rawPart of parts) {
    const part = rawPart.replace(/^\r?\n/, "");
    if (!part.trim() || part.trim() === "--") continue;
    const separator = part.includes("\r\n\r\n") ? "\r\n\r\n" : "\n\n";
    const separatorIndex = part.indexOf(separator);
    if (separatorIndex < 0) continue;
    const headers = part.slice(0, separatorIndex);
    const disposition = headers.match(/content-disposition:\s*([^\r\n]+)/i)?.[1] ?? "";
    const rawName = disposition.match(/name="([^"]+)"/)?.[1] ?? disposition.match(/filename="([^"]+)"/)?.[1];
    if (!rawName) continue;
    const path = rawName === "metadata" ? "metadata.json" : rawName;
    const content = part.slice(separatorIndex + separator.length).replace(/\r?\n--$/, "").replace(/\r?\n$/, "");
    if (content.length <= MAX_FILE_BYTES || isHighPriorityPath(path)) files.push({ path, content, size: content.length });
    if (files.length >= MAX_FILES) break;
  }
  return files;
}

function isTextPath(path: string) {
  const lower = path.toLowerCase();
  return TEXT_EXTENSIONS.has(lower.slice(lower.lastIndexOf("."))) || lower.includes("wrangler") || lower.includes("dockerfile");
}

function isHighPriorityPath(path: string) {
  return pathPriority(path) <= 1;
}

function pathPriority(path: string) {
  if (/(^|\/)metadata\.json$/.test(path)) return 0;
  if (/(^|\/)wrangler\.(jsonc|json|toml)$/.test(path)) return 0;
  if (/(^|\/)(package\.json|vite\.config\.[jt]s|tsconfig[^/]*\.json)$/.test(path)) return 1;
  if (/(^|\/)(src|worker)\//.test(path)) return 2;
  if (/\.(mjs|js|ts|tsx|jsx|cjs)$/.test(path)) return 3;
  return 4;
}

function trimContent(content: string) {
  return content.slice(0, MAX_FILE_BYTES);
}
