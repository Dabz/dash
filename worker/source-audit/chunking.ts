import AbstractSyntaxTree from "abstract-syntax-tree";
import type { SourceFileRecord } from "../audit/repository";

const MAX_REVIEW_FILE_BYTES = 96 * 1024;
const TARGET_CHUNK_BYTES = 64 * 1024;
const SOFT_MAX_CHUNK_BYTES = 96 * 1024;
const CHUNK_OVERLAP_BYTES = 2 * 1024;
const MAX_CHUNKS_PER_FILE = 80;

type RangedNode = { type: string; range?: [number, number]; body?: RangedNode[] | { body?: RangedNode[] }; expression?: RangedNode; id?: { name?: string } };
type RangedProgram = { body?: RangedNode[] };
type SplitRange = { start: number; end: number; mode: string; context?: string };

const JS_EXTENSIONS = new Set([".cjs", ".js", ".jsx", ".mjs", ".ts", ".tsx"]);

export function prepareSourceFilesForReview(files: SourceFileRecord[]) {
  return files.flatMap((file) => chunkSourceFile(file));
}

function chunkSourceFile(file: SourceFileRecord): SourceFileRecord[] {
  if (byteLength(file.content) <= MAX_REVIEW_FILE_BYTES) return [{ ...file, size: byteLength(file.content) }];
  const ranges = isJavaScriptPath(file.path) ? astRanges(file) : [];
  const chunks = ranges.length ? chunksFromRanges(file, ranges) : fallbackChunks(file);
  return chunks.length ? chunks : fallbackChunks(file);
}

function astRanges(file: SourceFileRecord): SplitRange[] {
  try {
    const program = AbstractSyntaxTree.parse(file.content, { module: true, next: true, jsx: /\.[tj]sx$/i.test(file.path), ranges: true }) as RangedProgram;
    const topLevel = (program.body ?? []).filter(hasRange);
    if (!topLevel.length) return [];
    const ranges = groupedNodeRanges(topLevel, "ast-top-level");
    if (ranges.some((range) => range.end - range.start > SOFT_MAX_CHUNK_BYTES * 2)) return ranges.flatMap((range) => splitLargeAstRange(file.content, topLevel, range));
    return ranges;
  } catch {
    return [];
  }
}

function groupedNodeRanges(nodes: RangedNode[], mode: string, context?: string) {
  const ranges: SplitRange[] = [];
  let start = nodes[0].range![0];
  let end = nodes[0].range![1];
  for (const node of nodes.slice(1)) {
    const nextEnd = node.range![1];
    if (nextEnd - start > TARGET_CHUNK_BYTES && end > start) {
      ranges.push({ start, end, mode, context });
      start = node.range![0];
    }
    end = nextEnd;
  }
  ranges.push({ start, end, mode, context });
  return ranges;
}

function splitLargeAstRange(content: string, topLevel: RangedNode[], range: SplitRange) {
  if (range.end - range.start <= SOFT_MAX_CHUNK_BYTES * 2) return [range];
  const owner = topLevel.find((node) => node.range?.[0] === range.start && node.range?.[1] === range.end);
  const nested = nestedStatementNodes(owner).filter(hasRange);
  if (nested.length > 1) return groupedNodeRanges(nested, "ast-nested", contextForNode(owner));
  return separatorRanges(content, range.start, range.end, "separator-within-ast", contextForNode(owner));
}

function nestedStatementNodes(node: RangedNode | undefined): RangedNode[] {
  if (!node) return [];
  if (Array.isArray(node.body)) return node.body;
  if (node.body && !Array.isArray(node.body) && Array.isArray(node.body.body)) return node.body.body;
  const expressionBody = node.expression?.body;
  if (expressionBody && !Array.isArray(expressionBody) && Array.isArray(expressionBody.body)) return expressionBody.body;
  return [];
}

function chunksFromRanges(file: SourceFileRecord, ranges: SplitRange[]) {
  const total = Math.min(ranges.length, MAX_CHUNKS_PER_FILE);
  const chunks = ranges.slice(0, MAX_CHUNKS_PER_FILE).map((range, index) => chunkRecord(file, file.content.slice(range.start, range.end), index + 1, total, range.mode, range.context));
  if (ranges.length > MAX_CHUNKS_PER_FILE) chunks.push(omittedChunk(file, ranges.length - MAX_CHUNKS_PER_FILE));
  return chunks;
}

function fallbackChunks(file: SourceFileRecord) {
  const ranges = separatorRanges(file.content, 0, file.content.length, "separator-fallback");
  return chunksFromRanges(file, ranges.length ? ranges : [{ start: 0, end: Math.min(file.content.length, TARGET_CHUNK_BYTES), mode: "character-fallback" }]);
}

function separatorRanges(content: string, start: number, end: number, mode: string, context?: string): SplitRange[] {
  const ranges: SplitRange[] = [];
  let cursor = start;
  while (cursor < end && ranges.length < MAX_CHUNKS_PER_FILE) {
    const target = Math.min(cursor + TARGET_CHUNK_BYTES, end);
    const splitAt = target === end ? end : findSplitPoint(content, cursor, target);
    ranges.push({ start: cursor, end: splitAt, mode, context });
    cursor = splitAt === end ? end : Math.max(splitAt - CHUNK_OVERLAP_BYTES, cursor + 1);
  }
  return ranges;
}

function findSplitPoint(content: string, start: number, target: number) {
  const floor = Math.max(start + Math.floor(TARGET_CHUNK_BYTES * 0.55), start + 1);
  const candidates = ["\n\n", "\n", ";", "}", ")", ","];
  for (const candidate of candidates) {
    const index = content.lastIndexOf(candidate, target);
    if (index >= floor) return index + candidate.length;
  }
  return target;
}

function chunkRecord(file: SourceFileRecord, content: string, index: number, total: number, mode: string, context?: string): SourceFileRecord {
  const header = chunkHeader(file.path, index, total, mode, context);
  const path = chunkPath(file.path, index, total);
  const fullContent = `${header}\n${content.trim()}`;
  return { path, content: fullContent, size: byteLength(fullContent) };
}

function omittedChunk(file: SourceFileRecord, omittedChunks: number): SourceFileRecord {
  const content = `${chunkCommentPrefix(file.path)} DashDoctor omitted ${omittedChunks} additional chunks from ${file.path} because the file exceeded the review chunk cap.`;
  return { path: chunkPath(file.path, MAX_CHUNKS_PER_FILE + 1, MAX_CHUNKS_PER_FILE + 1).replace(/\.chunk-/, ".omitted-"), content, size: byteLength(content) };
}

function chunkHeader(path: string, index: number, total: number, mode: string, context?: string) {
  const prefix = chunkCommentPrefix(path);
  return [
    `${prefix} DashDoctor source chunk`,
    `${prefix} Original file: ${path}`,
    `${prefix} Chunk: ${index} of ${total}`,
    `${prefix} Split mode: ${mode}`,
    context ? `${prefix} Context: ${context}` : "",
  ].filter(Boolean).join("\n");
}

function chunkCommentPrefix(path: string) {
  return /\.(css|html|md|txt|ya?ml|toml|jsonc?|vue|astro)$/i.test(path) ? "#" : "//";
}

function chunkPath(path: string, index: number, total: number) {
  const suffix = `.chunk-${String(index).padStart(3, "0")}-of-${String(total).padStart(3, "0")}`;
  const dot = path.lastIndexOf(".");
  if (dot <= path.lastIndexOf("/")) return `${path}${suffix}`;
  return `${path.slice(0, dot)}${suffix}${path.slice(dot)}`;
}

function isJavaScriptPath(path: string) {
  const lower = path.toLowerCase();
  return JS_EXTENSIONS.has(lower.slice(lower.lastIndexOf(".")));
}

function hasRange(node: RangedNode): node is RangedNode & { range: [number, number] } {
  return Array.isArray(node.range) && typeof node.range[0] === "number" && typeof node.range[1] === "number" && node.range[1] > node.range[0];
}

function contextForNode(node: RangedNode | undefined) {
  if (!node) return undefined;
  const name = node.id?.name;
  return name ? `${node.type} ${name}` : node.type;
}

function byteLength(content: string) {
  return new TextEncoder().encode(content).byteLength;
}
