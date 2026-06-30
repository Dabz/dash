import { useEffect, useState, useTransition } from "react";
import { useNavigate, useParams } from "react-router";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { getSession, listAudits, startAudit } from "../../lib/api";
import type { SessionResponse } from "../../types";

export function NewAudit() {
  const { accountId = "" } = useParams();
  return <NewAuditForAccount accountId={accountId} />;
}

export function PrimaryNewAudit() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading account" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <NewAuditForAccount accountId={primary.account.accountId} primary />;
}

function NewAuditForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [session, setSession] = useState<SessionResponse>();
  const [checkedRunningAudit, setCheckedRunningAudit] = useState(false);
  const [pending, startTransition] = useTransition();
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    Promise.all([getSession(), listAudits(accountId)]).then(([sessionData, auditData]) => {
      if (!active) return;
      const runningAudit = auditData.audits.find((audit) => audit.status === "queued" || audit.status === "running");
      if (runningAudit) {
        navigate(primary ? `/audits/${runningAudit.id}` : `/accounts/${accountId}/audits/${runningAudit.id}`, { replace: true });
        return;
      }
      setSession(sessionData);
      setCheckedRunningAudit(true);
    }).catch(() => {
      if (active) getSession().then((sessionData) => { if (active) { setSession(sessionData); setCheckedRunningAudit(true); } });
    });
    return () => { active = false; };
  }, [accountId, navigate, primary]);
  if (!checkedRunningAudit) return <StatusCard title="Checking active audits" />;
  return <section><div className="section-heading"><h1>Start account audit</h1><p>The workflow will inspect limits, anti-patterns, security, costs, and deployment opportunities. Results appear as modules complete.</p></div><div className="card narrow"><button className="primary" disabled={!session?.csrfToken || pending} onClick={() => { const csrfToken = session?.csrfToken; if (!csrfToken) return; startTransition(() => { startAudit(accountId, csrfToken).then((result) => navigate(primary ? `/audits/${result.runId}` : `/accounts/${accountId}/audits/${result.runId}`)); }); }}>{pending ? "Starting..." : "Start audit workflow"}</button></div></section>;
}
