import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { LoadingButton } from "../../components/LoadingButton";
import { EmptyState, FirstAuditPrompt, StatusCard } from "../../components/LoadingStates";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { deleteAudit, getSession, listAudits } from "../../lib/api";
import type { AuditRun, SessionResponse } from "../../types";

type AuditSortKey = "status" | "currentPhase" | "score" | "findings" | "createdAt";
type SortDirection = "asc" | "desc";

export function PrimaryAuditsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading audits" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <AuditsForAccount accountId={primary.account.accountId} primary />;
}

export function AuditsForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [audits, setAudits] = useState<AuditRun[]>([]);
  const [session, setSession] = useState<SessionResponse>();
  const reload = () => listAudits(accountId).then((data) => setAudits(data.audits));
  useEffect(() => { listAudits(accountId).then((data) => setAudits(data.audits)); }, [accountId]);
  useEffect(() => { getSession().then(setSession); }, []);
  return <section><div className="section-heading split"><div><h1>Audits</h1><p>All previous reports for the connected Cloudflare account.</p></div><Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Start audit</Link></div>{!audits.length ? <div className="card"><FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} compact /></div> : <AuditTable audits={audits} accountId={accountId} primary={primary} csrfToken={session?.csrfToken} onDelete={reload} />}</section>;
}

function AuditTable({ audits, accountId, primary, csrfToken, onDelete }: { audits: AuditRun[]; accountId: string; primary: boolean; csrfToken?: string; onDelete: () => void }) {
  const [sort, setSort] = useState<{ key: AuditSortKey; direction: SortDirection }>({ key: "createdAt", direction: "desc" });
  const sortedAudits = useMemo(() => sortAudits(audits, sort.key, sort.direction), [audits, sort]);
  const sortBy = (key: AuditSortKey) => setSort((current) => current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" });

  return (
    <div className="data-table-wrap">
      <table className="data-table audit-table">
        <thead>
          <tr>
            <SortableHeader label="Status" sortKey="status" activeSort={sort} onSort={sortBy} />
            <SortableHeader label="Current Phase" sortKey="currentPhase" activeSort={sort} onSort={sortBy} />
            <SortableHeader label="Score" sortKey="score" activeSort={sort} onSort={sortBy} />
            <SortableHeader label="Findings" sortKey="findings" activeSort={sort} onSort={sortBy} />
            <SortableHeader label="Created At" sortKey="createdAt" activeSort={sort} onSort={sortBy} />
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {sortedAudits.map((audit) => <AuditTableRow audit={audit} accountId={accountId} primary={primary} csrfToken={csrfToken} onDelete={onDelete} key={audit.id} />)}
        </tbody>
      </table>
    </div>
  );
}

function SortableHeader({ label, sortKey, activeSort, onSort }: { label: string; sortKey: AuditSortKey; activeSort: { key: AuditSortKey; direction: SortDirection }; onSort: (key: AuditSortKey) => void }) {
  const active = activeSort.key === sortKey;
  return <th aria-sort={active ? (activeSort.direction === "asc" ? "ascending" : "descending") : "none"}><button className="table-sort-button" type="button" onClick={() => onSort(sortKey)}>{label}<span aria-hidden="true">{active ? (activeSort.direction === "asc" ? "↑" : "↓") : "↕"}</span></button></th>;
}

function AuditTableRow({ audit, accountId, primary, csrfToken, onDelete }: { audit: AuditRun; accountId: string; primary: boolean; csrfToken?: string; onDelete: () => void }) {
  const href = primary ? `/audits/${audit.id}` : `/accounts/${accountId}/audits/${audit.id}`;
  return (
    <tr>
      <td><Link to={href}>{audit.status}</Link></td>
      <td>{audit.currentPhase}</td>
      <td>{audit.summary?.score ?? "--"}</td>
      <td>{audit.summary?.findingsCount ?? audit.findings?.length ?? "--"}</td>
      <td>{formatDate(audit.createdAt)}</td>
      <td className="table-action-cell"><LoadingButton className="danger compact-button" disabled={!csrfToken} onClick={() => { if (!csrfToken || !confirm("Delete this audit and all associated information?")) return; return deleteAudit(accountId, audit.id, csrfToken).then(onDelete); }}>Delete</LoadingButton></td>
    </tr>
  );
}

function formatDate(value?: string) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function sortAudits(audits: AuditRun[], key: AuditSortKey, direction: SortDirection) {
  const multiplier = direction === "asc" ? 1 : -1;
  return [...audits].sort((a, b) => {
    const result = compareAuditValue(auditSortValue(a, key), auditSortValue(b, key));
    return result === 0 ? compareAuditValue(a.createdAt ?? "", b.createdAt ?? "") * -1 : result * multiplier;
  });
}

function auditSortValue(audit: AuditRun, key: AuditSortKey) {
  if (key === "score") return audit.summary?.score;
  if (key === "findings") return audit.summary?.findingsCount ?? audit.findings?.length;
  if (key === "createdAt") return Date.parse(audit.createdAt ?? "");
  return audit[key] ?? "";
}

function compareAuditValue(left: string | number | undefined, right: string | number | undefined) {
  const normalizedLeft = normalizeSortValue(left);
  const normalizedRight = normalizeSortValue(right);
  if (typeof normalizedLeft === "number" && typeof normalizedRight === "number") return normalizedLeft - normalizedRight;
  return String(normalizedLeft).localeCompare(String(normalizedRight), undefined, { numeric: true, sensitivity: "base" });
}

function normalizeSortValue(value: string | number | undefined) {
  if (typeof value === "number") return Number.isNaN(value) ? -Infinity : value;
  return value ?? "";
}
