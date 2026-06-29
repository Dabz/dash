import { useEffect, useState } from "react";
import { Link } from "react-router";
import { AuditRow } from "../../components/AuditRow";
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
  return <section><div className="section-heading split"><div><h1>Audits</h1><p>All previous reports for the connected Cloudflare account.</p></div><Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Start audit</Link></div><div className="card">{!audits.length ? <FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} compact /> : audits.map((audit) => <div className="audit-row-actions" key={audit.id}><AuditRow audit={audit} accountId={accountId} primary={primary} /><button className="danger compact-button" disabled={!session?.csrfToken} onClick={() => { if (!session?.csrfToken || !confirm("Delete this audit and all associated information?")) return; deleteAudit(accountId, audit.id, session.csrfToken).then(reload); }}>Delete</button></div>)}</div></section>;
}
