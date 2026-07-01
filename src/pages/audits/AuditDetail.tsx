import { useAgent } from "agents/react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ApplicationCard, type SourceAuditStatus } from "../../components/ApplicationComponents";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { LoadingButton } from "../../components/LoadingButton";
import { ActionPlan, BestPracticesPanel, BillingPanel, CategoryBreakdown, ErrorPanel, Findings, Metrics, UsageGraphs } from "../../components/ReportComponents";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { deleteAudit, getAudit, getSession, listSourceUploads } from "../../lib/api";
import type { AgentState, AuditRun, SessionResponse, SourceUploadListItem } from "../../types";

export function AuditDetail() {
  const { accountId = "", runId = "" } = useParams();
  return <AuditDetailForAccount accountId={accountId} runId={runId} />;
}

export function PrimaryAuditDetail() {
  const { runId = "" } = useParams();
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading account" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <AuditDetailForAccount accountId={primary.account.accountId} runId={runId} primary />;
}

function AuditDetailForAccount({ accountId, runId, primary = false }: { accountId: string; runId: string; primary?: boolean }) {
  const [session, setSession] = useState<SessionResponse>();
  const [audit, setAudit] = useState<AuditRun>();
  const [agentState, setAgentState] = useState<AgentState>();
  const [sourceUploads, setSourceUploads] = useState<SourceUploadListItem[]>([]);
  const navigate = useNavigate();
  useEffect(() => { getSession().then(setSession).catch(() => setSession({ authenticated: false })); }, []);
  useAgent<AgentState>({ agent: "AuditSessionAgent", name: session?.userId ? auditSessionAgentName(session.userId, accountId) : `audit-session-pending-${accountId}`, onStateUpdate: setAgentState });
  useEffect(() => { let active = true; const load = () => getAudit(accountId, runId).then((data) => active && setAudit(data.audit)); load(); const interval = window.setInterval(load, 2500); return () => { active = false; window.clearInterval(interval); }; }, [accountId, runId]);
  useEffect(() => { listSourceUploads(accountId).then((data) => setSourceUploads(data.uploads)).catch(() => setSourceUploads([])); }, [accountId]);
  if (!audit) return <StatusCard title="Loading audit" />;
  const status = agentState?.activeRunId === runId ? agentState.status : audit.status;
  const progress = Math.max(Number(audit.progressPercent ?? 0), agentState?.activeRunId === runId ? agentState.progressPercent : 0);
  const hasReportData = Boolean(audit.findings?.length || audit.summary?.findingsCount || audit.summary?.usageGraphs?.length || audit.summary?.limitCards?.length || audit.summary?.billing?.subscriptions.length || audit.summary?.bestPractices?.length);
  const isRunningWithoutData = ["queued", "running"].includes(status) && !hasReportData;
  return <section><div className="section-heading split"><div><h1>Audit report</h1><p>{agentState?.message ?? `Current phase: ${audit.currentPhase}`}</p></div><div className="actions compact"><a className="secondary" href={`/api/accounts/${accountId}/audits/${runId}/report.json`}>Download JSON</a><LoadingButton className="danger" disabled={!session?.csrfToken} onClick={() => { if (!session?.csrfToken || !confirm("Delete this audit report and all associated findings, modules, and stored artifacts?")) return; return deleteAudit(accountId, runId, session.csrfToken).then(() => navigate(primary ? "/audits" : `/accounts/${accountId}`)); }}>Delete audit</LoadingButton></div></div>{isRunningWithoutData ? <RunningAuditProgress status={status} progress={progress} step={agentState?.message ?? audit.currentPhase} /> : null}{!isRunningWithoutData ? <><div className="card status-card"><span>Workflow status</span><strong>{status === "completed" ? "Completed" : status}</strong><p>{status === "completed" ? "The latest audit is complete and ready to explore." : "The audit is running. This report will update as new data is written."}</p><AuditStatusStats audit={audit} /></div><Metrics audit={audit} /><AuditApplications audit={audit} accountId={accountId} primary={primary} sourceAuditStatus={buildSourceAuditStatus(sourceUploads)} /><ActionPlan audit={audit} /><CategoryBreakdown audit={audit} /><BillingPanel audit={audit} /><BestPracticesPanel audit={audit} /><ErrorPanel audit={audit} /><UsageGraphs graphs={audit.summary?.usageGraphs ?? []} /><Findings findings={audit.findings ?? []} applications={audit.summary?.applications ?? []} accountId={accountId} primary={primary} /></> : null}</section>;
}

function AuditStatusStats({ audit }: { audit: AuditRun }) {
  const applications = audit.summary?.applicationsScanned ?? audit.summary?.applications?.length ?? 0;
  const critical = audit.summary?.bySeverity?.critical ?? audit.findings?.filter((finding) => finding.severity === "critical").length ?? 0;
  return <div className="status-stats"><div><span>Applications discovered</span><strong>{applications}</strong></div><div><span>Critical recommendations</span><strong>{critical}</strong></div></div>;
}

function AuditApplications({ audit, accountId, primary, sourceAuditStatus }: { audit: AuditRun; accountId: string; primary: boolean; sourceAuditStatus: Record<string, SourceAuditStatus> }) {
  const applications = audit.summary?.applications ?? [];
  if (!applications.length) return null;
  return <div className="card audit-applications"><div className="split"><div><h2>Applications discovered</h2><p>Applications reconstructed from Workers and bindings during this audit.</p></div><span>{applications.length}</span></div><div className="application-grid compact">{applications.map((application) => <ApplicationCard application={application} accountId={accountId} primary={primary} sourceAuditStatus={sourceAuditStatus[application.id]} key={application.id ?? application.primaryWorkerName} />)}</div></div>;
}

function buildSourceAuditStatus(uploads: SourceUploadListItem[]) {
  const statuses: Record<string, SourceAuditStatus> = {};
  for (const upload of uploads) {
    if (statuses[upload.applicationId]) continue;
    statuses[upload.applicationId] = upload.status === "completed" ? "completed" : upload.status === "failed" ? "failed" : "pending";
  }
  return statuses;
}

function RunningAuditProgress({ status, progress, step }: { status: string; progress: number; step: string }) {
  return <section className="card running-audit-card"><span>Audit in progress</span><h1>{status === "queued" ? "Queued" : "Running"}</h1><p>{step}</p><div className="progress-meta"><strong>{Math.round(progress)}%</strong><small>{step}</small></div><div className="progress audit-progress"><div style={{ width: `${Math.max(2, Math.min(100, progress))}%` }} /></div></section>;
}

function auditSessionAgentName(userId: string, accountId: string) {
  return `audit-session-${userId.replace(/[^a-zA-Z0-9_-]/g, "-")}-${accountId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}
