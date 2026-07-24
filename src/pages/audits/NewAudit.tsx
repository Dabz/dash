import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { LoadingButton } from "../../components/LoadingButton";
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
  const [error, setError] = useState("");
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
  const handleStartAudit = () => {
    const csrfToken = session?.csrfToken;
    if (!csrfToken) return;
    setError("");
    return startAudit(accountId, csrfToken)
      .then((result) => navigate(primary ? `/audits/${result.runId}` : `/accounts/${accountId}/audits/${result.runId}`))
      .catch((error) => setError(error instanceof Error && error.message === "token_expired" ? "Your Cloudflare token expired. Please log in again." : "Audit could not be started."));
  };
  return (
    <section className="new-audit-page">
      <div className="audit-launch-hero">
        <div className="audit-launch-copy">
          <p className="eyebrow">Account audit</p>
          <h1>Launch a fresh Cloudflare health check.</h1>
          <p>DashDoctor will map applications, inspect product configuration, collect usage signals, and turn the account snapshot into prioritized recommendations as each module finishes.</p>
          <div className="audit-launch-actions">
            <LoadingButton className="primary" disabled={!session?.csrfToken} onClick={handleStartAudit}>Start audit workflow</LoadingButton>
            {error ? <a className="secondary" href="/api/oauth/start">Log in again</a> : null}
            <span>Redirects to a live report with module progress.</span>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
        </div>
        <div className="audit-orbit-card" aria-label="Audit readiness preview">
          <div className="orbit-ring"><span /><span /><strong>Ready</strong></div>
          <div className="orbit-status"><span>Workflow</span><strong>Account scan</strong><small>Queued modules start immediately after launch.</small></div>
          <div className="orbit-pills"><span>Apps</span><span>Security</span><span>Usage</span><span>Deploy</span></div>
        </div>
      </div>

      <div className="audit-module-grid" aria-label="Audit modules">
        {auditModules.map((module) => <article key={module.title}><span>{module.step}</span><h2>{module.title}</h2><p>{module.description}</p></article>)}
      </div>

      <div className="audit-next-card">
        <div><p className="eyebrow">What happens next</p><h2>Results stream into the report while the workflow runs.</h2></div>
        <ul>
          <li>DashDoctor redirects you to the new audit report.</li>
          <li>Applications and product relationships appear as discovery completes.</li>
          <li>Recommendations are saved locally for comparison across future audits.</li>
        </ul>
      </div>
    </section>
  );
}

const auditModules = [
  { step: "01", title: "Discover topology", description: "Groups Workers, routes, domains, service references, and bindings into application views." },
  { step: "02", title: "Check posture", description: "Reviews limits, security settings, anti-patterns, compatibility dates, and deployment risks." },
  { step: "03", title: "Read usage signals", description: "Pulls available product metrics for D1, KV, Durable Objects, Workers AI, and related resources." },
  { step: "04", title: "Prioritize fixes", description: "Writes evidence-backed findings with severity, resource context, and concrete remediation steps." },
];
