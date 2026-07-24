import { useAgent } from "agents/react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams } from "react-router";
import { ApplicationCard, type SourceAuditStatus } from "../../components/ApplicationComponents";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { LoadingButton } from "../../components/LoadingButton";
import { ActionPlan, BestPracticesPanel, CategoryBreakdown, ErrorPanel, Findings, Metrics, UsageGraphs } from "../../components/ReportComponents";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { auditDiscoveredSources, deleteAudit, getAudit, getSession, listSourceUploads } from "../../lib/api";
import type { AgentState, AuditRun, SessionResponse, SourceUploadListItem, WorkerSourceSnapshot } from "../../types";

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
  const [discoveredSources, setDiscoveredSources] = useState<WorkerSourceSnapshot[]>([]);
  const [bulkSourcePending, setBulkSourcePending] = useState(false);
  const [bulkSourceMessage, setBulkSourceMessage] = useState("");
  const [showBulkSourceModal, setShowBulkSourceModal] = useState(false);
  const navigate = useNavigate();
  const loadSourceCoverage = useCallback(() => listSourceUploads(accountId).then((data) => { setSourceUploads(data.uploads); setDiscoveredSources(data.discoveredSources); }), [accountId]);
  useEffect(() => { getSession().then(setSession).catch(() => setSession({ authenticated: false })); }, []);
  useAgent<AgentState>({ agent: "AuditSessionAgent", name: session?.userId ? auditSessionAgentName(session.userId, accountId) : `audit-session-pending-${accountId}`, onStateUpdate: setAgentState });
  useEffect(() => { let active = true; const load = () => getAudit(accountId, runId).then((data) => active && setAudit(data.audit)); load(); const interval = window.setInterval(load, 2500); return () => { active = false; window.clearInterval(interval); }; }, [accountId, runId]);
  useEffect(() => { loadSourceCoverage().catch(() => { setSourceUploads([]); setDiscoveredSources([]); }); }, [loadSourceCoverage]);
  if (!audit) return <StatusCard title="Loading audit" />;
  const status = agentState?.activeRunId === runId ? agentState.status : audit.status;
  const progress = Math.max(Number(audit.progressPercent ?? 0), agentState?.activeRunId === runId ? agentState.progressPercent : 0);
  const sourceCoverage = buildSourceCoverage(audit, sourceUploads, discoveredSources);
  const startBulkSourceAudit = () => {
    if (!session?.csrfToken) return;
    setShowBulkSourceModal(false);
    setBulkSourcePending(true);
    setBulkSourceMessage("");
    return auditDiscoveredSources(accountId, session.csrfToken)
      .then((result) => {
        setBulkSourceMessage(`Started ${result.started.length} source audit${result.started.length === 1 ? "" : "s"}. ${result.skipped.length ? `${result.skipped.length} skipped.` : ""}`.trim());
        return loadSourceCoverage();
      })
      .catch((error) => setBulkSourceMessage(error instanceof Error && error.message === "token_expired" ? "Your Cloudflare token expired. Please log in again." : "Source audits could not be started."))
      .finally(() => setBulkSourcePending(false));
  };
  const hasReportData = Boolean(audit.findings?.length || audit.summary?.findingsCount || audit.summary?.usageGraphs?.length || audit.summary?.limitCards?.length || audit.summary?.bestPractices?.length);
  const isRunningWithoutData = ["queued", "running"].includes(status) && !hasReportData;
  return <section><div className="section-heading split">
    <div>
      <h1>Audit report</h1>
      <p>{agentState?.message ?? `Current phase: ${audit.currentPhase}`}</p>
      </div>
      <div className="actions compact">
        {status === "completed" && sourceCoverage.auditableDiscoveredCount ? <LoadingButton className="primary" loading={bulkSourcePending} disabled={!session?.csrfToken} onClick={() => setShowBulkSourceModal(true)}>Audit all Discovered source</LoadingButton> : null}
        <a className="secondary" href={`/api/accounts/${accountId}/audits/${runId}/report.json`}>Download JSON</a>
        <LoadingButton className="danger" disabled={!session?.csrfToken} onClick={() => { if (!session?.csrfToken || !confirm("Delete this audit report and all associated findings, modules, and stored artifacts?")) return; return deleteAudit(accountId, runId, session.csrfToken).then(() => navigate(primary ? "/audits" : `/accounts/${accountId}`)); }}>Delete audit</LoadingButton>
        </div>
         </div>{isRunningWithoutData ?  <RunningAuditProgress status={status} progress={progress} step={agentState?.message ?? audit.currentPhase} /> : null}
        {!isRunningWithoutData ? <>
        <div className="card status-card">
          <span>Workflow status</span><strong>{status === "completed" ? "Completed" : status}</strong>
          <p>{status === "completed" ? "The latest audit is complete and ready to explore." : "The audit is running. This report will update as new data is written."}</p>
          <AuditStatusStats audit={audit} />
          </div><Metrics audit={audit} />
          <MissingSourceCodeHighlight sourceCoverage={sourceCoverage} accountId={accountId} primary={primary} status={status} bulkMessage={bulkSourceMessage} />
          <AuditApplications audit={audit} accountId={accountId} primary={primary} sourceAuditStatus={buildSourceAuditStatus(sourceUploads)} />
          <ActionPlan audit={audit} />
          <CategoryBreakdown audit={audit} />
          <BestPracticesPanel audit={audit} />
          <ErrorPanel audit={audit} />
          <UsageGraphs graphs={audit.summary?.usageGraphs ?? []} />
          <Findings findings={audit.findings ?? []} applications={audit.summary?.applications ?? []} accountId={accountId} primary={primary} /></> : null}
          {showBulkSourceModal ? <BulkSourcePricingModal count={sourceCoverage.auditableDiscoveredCount} onClose={() => setShowBulkSourceModal(false)} onAccept={startBulkSourceAudit} /> : null}
           </section>;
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

function MissingSourceCodeHighlight({ sourceCoverage, accountId, primary, status, bulkMessage }: { sourceCoverage: SourceCoverage; accountId: string; primary: boolean; status: string; bulkMessage: string }) {
  if (status !== "completed") return null;
  const { notAudited, discoveredApplicationIds, auditableDiscoveredCount } = sourceCoverage;
  if (!notAudited.length) return null;
  return <div className="notice-banner audit-source-coverage"><strong>Source code audit coverage is incomplete</strong><p>{notAudited.length} discovered application{notAudited.length === 1 ? " has" : "s have"} no completed source audit yet. {auditableDiscoveredCount ? "Use the top-page action to start audits from downloaded Worker source, " : ""}or open an application to override with Git or uploaded files.</p>{bulkMessage ? <p className="form-help">{bulkMessage} {bulkMessage.includes("expired") ? <a href="/api/oauth/start">Log in again</a> : null}</p> : null}<div className="missing-source-list">{notAudited.map(({ application, upload }) => <Link className="secondary source-coverage-link" key={application.id} to={primary ? `/applications/${application.id}/source` : `/accounts/${accountId}/applications/${application.id}/source`}><span>{application.name}</span><small>{sourceAuditCoverageLabel(upload?.status, discoveredApplicationIds.has(application.id))}</small></Link>)}</div></div>;
}

type SourceCoverage = ReturnType<typeof buildSourceCoverage>;

function buildSourceCoverage(audit: AuditRun, sourceUploads: SourceUploadListItem[], discoveredSources: WorkerSourceSnapshot[]) {
  const applications = audit.summary?.applications ?? [];
  const latestUploadByApplication = new Map<string, SourceUploadListItem>();
  for (const upload of sourceUploads) {
    if (!latestUploadByApplication.has(upload.applicationId)) latestUploadByApplication.set(upload.applicationId, upload);
  }
  const discoveredApplicationIds = new Set(discoveredSources.map((source) => source.applicationId));
  const notAudited = applications.map((application) => ({ application, upload: latestUploadByApplication.get(application.id) })).filter(({ upload }) => upload?.status !== "completed");
  const auditableDiscoveredCount = notAudited.filter(({ application, upload }) => discoveredApplicationIds.has(application.id) && !["queued", "running"].includes(upload?.status ?? "")).length;
  return { notAudited, discoveredApplicationIds, auditableDiscoveredCount };
}

function BulkSourcePricingModal({ count, onAccept, onClose }: { count: number; onAccept: () => void | Promise<void>; onClose: () => void }) {
  return createPortal(<div className="modal-backdrop" onClick={onClose}><section className="card recommendation-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}>Close</button><span className="badge medium">AI cost notice</span><h2>Audit all discovered source?</h2><p>This will start source-code audits for {count} discovered application{count === 1 ? "" : "s"} using Cloudflare Workers AI in your connected Cloudflare account.</p><p>Workers AI usage can incur Cloudflare charges depending on your plan, free allocation, and current usage. Continue only if you accept those potential costs.</p><div className="actions compact"><LoadingButton className="primary" onClick={onAccept}>Accept pricing risk and start</LoadingButton><button className="secondary" onClick={onClose}>Cancel</button></div></section></div>, document.body);
}

function sourceAuditCoverageLabel(status?: string, hasDiscoveredSource = false) {
  if (!status) return hasDiscoveredSource ? "Discovered source ready" : "Not uploaded";
  if (status === "failed") return "Audit failed";
  if (status === "queued") return "Audit queued";
  if (status === "running") return "Audit running";
  if (status === "cancelled") return "Audit stopped";
  return "Not audited";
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
  const normalizedProgress = Number.isFinite(progress) ? progress : 0;
  const boundedProgress = Math.max(2, Math.min(100, normalizedProgress));
  const roundedProgress = Math.round(boundedProgress);
  return (
    <section className="running-audit-card audit-run-progress-card">
      <div className="audit-run-progress-copy">
        <p className="eyebrow">Audit in progress</p>
        <h1>{status === "queued" ? "Queued for launch" : "Scanning your account"}</h1>
        <p>DashDoctor is collecting account data, rebuilding application relationships, and preparing recommendations. This report will unlock as soon as the first modules finish.</p>
        <div className="audit-current-step"><span>Current step</span><strong>{step}</strong></div>
        <div className="progress audit-progress"><div style={{ width: `${boundedProgress}%` }} /></div>
      </div>
      <div className="audit-run-progress-panel" aria-label="Audit progress">
        <div className="audit-progress-orbit" style={{ background: `conic-gradient(#0284c7 0% ${boundedProgress}%, #dbeafe ${boundedProgress}% 100%)` }}><strong>{roundedProgress}%</strong><span>{status}</span></div>
        <div className="audit-progress-steps">
          {auditProgressStages.map((stage) => <div className={boundedProgress >= stage.threshold ? "complete" : "pending"} key={stage.label}><span>{stage.index}</span><strong>{stage.label}</strong></div>)}
        </div>
      </div>
    </section>
  );
}

const auditProgressStages = [
  { index: "01", label: "Connect", threshold: 5 },
  { index: "02", label: "Discover", threshold: 25 },
  { index: "03", label: "Analyze", threshold: 55 },
  { index: "04", label: "Report", threshold: 85 },
];

function auditSessionAgentName(userId: string, accountId: string) {
  return `audit-session-${userId.replace(/[^a-zA-Z0-9_-]/g, "-")}-${accountId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}
