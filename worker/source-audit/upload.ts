import AdmZip from "adm-zip";
import type { SourceFileRecord } from "../audit/repository";

const MAX_FILES = 120;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const TEXT_EXTENSIONS = new Set([".cjs", ".css", ".env", ".html", ".js", ".json", ".jsonc", ".jsx", ".md", ".mjs", ".toml", ".ts", ".tsx", ".txt", ".vue", ".yaml", ".yml", ".py"]);

export async function sourceFilesFromFormData(formData: FormData) {
  const files: SourceFileRecord[] = [];
  const names: string[] = [];
  for (const value of formData.getAll("source")) {
    if (!(value instanceof File)) continue;
    names.push(value.name);
    if (value.name.toLowerCase().endsWith(".zip")) files.push(...(await filesFromZip(await value.arrayBuffer())));
    else if (isTextPath(value.name)) files.push({ path: value.name, content: trimContent(await value.text()), size: value.size });
    if (files.length >= MAX_FILES) break;
  }
  return { fileName: names.join(", ") || "source upload", files: files.slice(0, MAX_FILES) };
}

export async function sourceFilesFromGitUrl(gitUrl: string) {
  if (isGitHubUrl(gitUrl)) return sourceFilesFromGitHub(gitUrl);
  const archiveUrls = archiveCandidates(gitUrl);
  let lastError: unknown;
  for (const archiveUrl of archiveUrls) {
    try {
      const response = await fetch(archiveUrl, { headers: { accept: "application/zip, application/octet-stream" } });
      if (!response.ok) throw new Error(`Archive fetch failed: ${response.status}`);
      return await filesFromZip(await response.arrayBuffer());
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Unable to fetch Git archive");
}

export async function filesFromZip(buffer: ArrayBuffer) {
  const zip = new AdmZip(Buffer.from(buffer));
  return zip.getEntries()
    .filter((entry) => !entry.isDirectory)
    .map((entry) => ({ entry, path: stripArchiveRoot(entry.entryName) }))
    .filter(({ entry, path }) => isTextPath(path) && !shouldSkipPath(path) && entry.header.size <= MAX_FILE_BYTES)
    .sort((a, b) => pathPriority(a.path) - pathPriority(b.path))
    .slice(0, MAX_FILES)
    .map(({ entry, path }) => ({ path, content: trimContent(entry.getData().toString("utf8")), size: entry.header.size }));
}

async function sourceFilesFromGitHub(rawUrl: string) {
  const url = new URL(rawUrl.trim().replace(/\.git$/, ""));
  const [owner, repo] = url.pathname.split("/").filter(Boolean);
  if (!owner || !repo) throw new Error("Unsupported GitHub URL");
  const repoResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: { accept: "application/vnd.github+json", "user-agent": "dashdoctor" } });
  if (!repoResponse.ok) throw new Error(`GitHub repository fetch failed: ${repoResponse.status}`);
  const repoData = await repoResponse.json<{ default_branch?: string }>();
  const branch = repoData.default_branch ?? "main";
  const treeResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, { headers: { accept: "application/vnd.github+json", "user-agent": "dashdoctor" } });
  if (!treeResponse.ok) throw new Error(`GitHub tree fetch failed: ${treeResponse.status}`);
  const treeData = await treeResponse.json<{ tree?: Array<{ path: string; type: string; size?: number; url?: string }> }>();
  const entries = (treeData.tree ?? [])
    .filter((entry) => entry.type === "blob" && entry.url && typeof entry.size === "number" && entry.size <= MAX_FILE_BYTES && isTextPath(entry.path) && !shouldSkipPath(entry.path))
    .sort((a, b) => pathPriority(a.path) - pathPriority(b.path))
    .slice(0, MAX_FILES);
  const files: SourceFileRecord[] = [];
  for (const entry of entries) {
    const blobResponse = await fetch(entry.url!, { headers: { accept: "application/vnd.github+json", "user-agent": "dashdoctor" } });
    if (!blobResponse.ok) continue;
    const blob = await blobResponse.json<{ content?: string; encoding?: string; size?: number }>();
    if (blob.encoding !== "base64" || !blob.content) continue;
    files.push({ path: entry.path, content: trimContent(atob(blob.content.replace(/\s/g, ""))), size: blob.size ?? entry.size ?? 0 });
  }
  return files;
}

function isGitHubUrl(rawUrl: string) {
  try {
    return new URL(rawUrl.trim().replace(/\.git$/, "")).hostname === "github.com";
  } catch {
    return false;
  }
}

function archiveCandidates(rawUrl: string) {
  const url = new URL(rawUrl.trim().replace(/\.git$/, ""));
  const [owner, repo] = url.pathname.split("/").filter(Boolean);
  if (!owner || !repo) throw new Error("Unsupported Git URL");
  if (url.hostname === "github.com") return [`https://codeload.github.com/${owner}/${repo}/zip/refs/heads/main`, `https://codeload.github.com/${owner}/${repo}/zip/refs/heads/master`];
  if (url.hostname === "gitlab.com") return [`https://gitlab.com/${owner}/${repo}/-/archive/main/${repo}-main.zip`, `https://gitlab.com/${owner}/${repo}/-/archive/master/${repo}-master.zip`];
  if (url.hostname === "bitbucket.org") return [`https://bitbucket.org/${owner}/${repo}/get/main.zip`, `https://bitbucket.org/${owner}/${repo}/get/master.zip`];
  throw new Error("Unsupported Git host");
}

function isTextPath(path: string) {
  const lower = path.toLowerCase();
  return TEXT_EXTENSIONS.has(lower.slice(lower.lastIndexOf("."))) || lower.includes("wrangler") || lower.includes("dockerfile");
}

function shouldSkipPath(path: string) {
  return /(node_modules|dist|build|\.git|\.wrangler|vendor|coverage)/.test(path) || /\.(lock|png|jpg|jpeg|gif|webp|pdf|zip)$/i.test(path);
}

function stripArchiveRoot(path: string) {
  const parts = path.split("/");
  return parts.length > 1 ? parts.slice(1).join("/") : path;
}

function pathPriority(path: string) {
  if (/(^|\/)wrangler\.(jsonc|json|toml)$/.test(path)) return 0;
  if (/(^|\/)(package\.json|vite\.config\.[jt]s|tsconfig[^/]*\.json)$/.test(path)) return 1;
  if (/(^|\/)(src|worker)\//.test(path)) return 2;
  return 3;
}

function trimContent(content: string) {
  return content.slice(0, MAX_FILE_BYTES);
}
