import { useEffect, useState, useTransition } from "react";
import { useNavigate, useParams } from "react-router";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { getSession, startAudit } from "../../lib/api";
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
  const [pending, startTransition] = useTransition();
  const navigate = useNavigate();
  useEffect(() => { getSession().then(setSession); }, []);
  return <section className="card narrow"><h1>Start account audit</h1><p>The workflow will inspect limits, anti-patterns, security, costs, and deployment opportunities. Results appear as modules complete.</p><button className="primary" disabled={!session?.csrfToken || pending} onClick={() => { const csrfToken = session?.csrfToken; if (!csrfToken) return; startTransition(() => { startAudit(accountId, csrfToken).then((result) => navigate(primary ? `/audits/${result.runId}` : `/accounts/${accountId}/audits/${result.runId}`)); }); }}>{pending ? "Starting..." : "Start audit workflow"}</button></section>;
}
