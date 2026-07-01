import { useEffect, useState } from "react";
import { Link } from "react-router";
import { LoadingButton } from "../../components/LoadingButton";
import { EmptyState, FirstAuditPrompt, StatusCard } from "../../components/LoadingStates";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { deleteAudit, getSession, listAudits } from "../../lib/api";
import type { AuditRun, SessionResponse } from "../../types";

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
  return (
    <div className="data-table-wrap">
      <table className="data-table audit-table">
        <thead>
          <tr><th>Status</th><th>Current Phase</th><th>Score</th><th>Findings</th><th>Created At</th><th>Actions</th></tr>
        </thead>
        <tbody>
          {audits.map((audit) => <AuditTableRow audit={audit} accountId={accountId} primary={primary} csrfToken={csrfToken} onDelete={onDelete} key={audit.id} />)}
        </tbody>
      </table>
    </div>
  );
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
