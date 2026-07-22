import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { EmptyState, StatusCard } from "../components/LoadingStates";
import { usePrimaryAccount } from "../hooks/usePrimaryAccount";
import { listSourceUploads } from "../lib/api";
import type { SourceUploadListItem } from "../types";

type SourceUploadSortKey = "application" | "source" | "status" | "files" | "findings" | "createdAt";
type SortDirection = "asc" | "desc";

export function PrimarySourceUploadsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading source uploads" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <SourceUploadsForAccount accountId={primary.account.accountId} primary />;
}

export function SourceUploadsPage() {
  const { accountId = "" } = useParams();
  return <SourceUploadsForAccount accountId={accountId} />;
}

function SourceUploadsForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [uploads, setUploads] = useState<SourceUploadListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  useEffect(() => { listSourceUploads(accountId).then((data) => setUploads(data.uploads)).finally(() => setLoading(false)); }, [accountId]);
  const latestByApplication = useMemo(() => dedupeByApplication(uploads), [uploads]);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return latestByApplication;
    return latestByApplication.filter((upload) => [upload.applicationName, upload.primaryWorkerName, upload.fileName, upload.gitUrl ?? "", upload.status].some((value) => value.toLowerCase().includes(normalized)));
  }, [latestByApplication, query]);
  if (loading) return <StatusCard title="Loading source uploads" />;
  return <section><div className="section-heading product-heading"><h1>Source code</h1><p>Uploaded source archives and Git repositories reviewed for application architecture recommendations.</p></div><div className="table-toolbar"><label className="table-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search source uploads" /></label></div>{!uploads.length ? <EmptyState title="No source code uploaded" cta="Open applications" href={primary ? "/applications" : `/accounts/${accountId}/applications`} /> : <SourceUploadsTable uploads={filtered} accountId={accountId} primary={primary} />}</section>;
}

function dedupeByApplication(uploads: SourceUploadListItem[]) {
  const byApplication = new Map<string, SourceUploadListItem>();
  for (const upload of sortSourceUploads(uploads, "createdAt", "desc")) if (!byApplication.has(upload.applicationId)) byApplication.set(upload.applicationId, upload);
  return Array.from(byApplication.values());
}

function SourceUploadsTable({ uploads, accountId, primary }: { uploads: SourceUploadListItem[]; accountId: string; primary: boolean }) {
  const [sort, setSort] = useState<{ key: SourceUploadSortKey; direction: SortDirection }>({ key: "createdAt", direction: "desc" });
  const sortedUploads = useMemo(() => sortSourceUploads(uploads, sort.key, sort.direction), [sort, uploads]);
  const sortBy = (key: SourceUploadSortKey) => setSort((current) => current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" });

  return <div className="data-table-wrap"><table className="data-table source-uploads-table"><thead><tr><SortableSourceHeader label="Application" sortKey="application" activeSort={sort} onSort={sortBy} /><SortableSourceHeader label="Source" sortKey="source" activeSort={sort} onSort={sortBy} /><SortableSourceHeader label="Status" sortKey="status" activeSort={sort} onSort={sortBy} /><SortableSourceHeader label="Files" sortKey="files" activeSort={sort} onSort={sortBy} /><SortableSourceHeader label="Findings" sortKey="findings" activeSort={sort} onSort={sortBy} /><SortableSourceHeader label="Uploaded At" sortKey="createdAt" activeSort={sort} onSort={sortBy} /></tr></thead><tbody>{sortedUploads.length ? sortedUploads.map((upload) => <tr key={upload.id}><td><Link to={primary ? `/applications/${upload.applicationId}/source` : `/accounts/${accountId}/applications/${upload.applicationId}/source`}>{upload.applicationName}</Link><small className="resource-id">{upload.primaryWorkerName}</small></td><td className="truncate-cell"><span>{upload.gitUrl || upload.fileName}</span></td><td>{upload.status}</td><td>{upload.filesCount}</td><td>{upload.findingsCount}</td><td>{formatDate(upload.createdAt)}</td></tr>) : <tr><td colSpan={6}>No source uploads match your search.</td></tr>}</tbody></table></div>;
}

function SortableSourceHeader({ label, sortKey, activeSort, onSort }: { label: string; sortKey: SourceUploadSortKey; activeSort: { key: SourceUploadSortKey; direction: SortDirection }; onSort: (key: SourceUploadSortKey) => void }) {
  const active = activeSort.key === sortKey;
  return <th aria-sort={active ? (activeSort.direction === "asc" ? "ascending" : "descending") : "none"}><button className="table-sort-button" type="button" onClick={() => onSort(sortKey)}>{label}<span aria-hidden="true">{active ? (activeSort.direction === "asc" ? "↑" : "↓") : "↕"}</span></button></th>;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function sortSourceUploads(uploads: SourceUploadListItem[], key: SourceUploadSortKey, direction: SortDirection) {
  const multiplier = direction === "asc" ? 1 : -1;
  return [...uploads].sort((a, b) => {
    const result = compareSourceUploadValue(sourceUploadSortValue(a, key), sourceUploadSortValue(b, key));
    return result === 0 ? compareSourceUploadValue(Date.parse(b.createdAt), Date.parse(a.createdAt)) : result * multiplier;
  });
}

function sourceUploadSortValue(upload: SourceUploadListItem, key: SourceUploadSortKey) {
  if (key === "application") return upload.applicationName;
  if (key === "source") return upload.gitUrl || upload.fileName;
  if (key === "files") return upload.filesCount;
  if (key === "findings") return upload.findingsCount;
  if (key === "createdAt") return Date.parse(upload.createdAt);
  return upload.status;
}

function compareSourceUploadValue(left: string | number | undefined, right: string | number | undefined) {
  const normalizedLeft = normalizeSortValue(left);
  const normalizedRight = normalizeSortValue(right);
  if (typeof normalizedLeft === "number" && typeof normalizedRight === "number") return normalizedLeft - normalizedRight;
  return String(normalizedLeft).localeCompare(String(normalizedRight), undefined, { numeric: true, sensitivity: "base" });
}

function normalizeSortValue(value: string | number | undefined) {
  if (typeof value === "number") return Number.isNaN(value) ? -Infinity : value;
  return value ?? "";
}
