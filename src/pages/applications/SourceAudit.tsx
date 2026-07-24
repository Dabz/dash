import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router";
import { ApplicationSideNav } from "../../components/ApplicationComponents";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { LoadingButton } from "../../components/LoadingButton";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import {
  getApplication,
  getApplicationSource,
  getSession,
  cancelApplicationSourceAudit,
  uploadApplicationSource,
} from "../../lib/api";
import type {
  Application,
  SourceAuditFinding,
  SourceFile,
  SourceUpload,
  WorkerSourceSnapshot,
} from "../../types";

const SOURCE_AUDIT_MODELS = ["@cf/moonshotai/kimi-k2.7-code", "@cf/moonshotai/kimi-k2.6", "@cf/zai-org/glm-5.2"];

export function SourceAuditPage() {
  const { applicationId = "" } = useParams();
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading source audit" />;
  if (!primary.account)
    return (
      <EmptyState
        title="No Cloudflare account available"
        cta="Log in"
        href="/api/oauth/start"
      />
    );
  return (
    <SourceAuditForAccount
      accountId={primary.account.accountId}
      applicationId={applicationId}
      primary
    />
  );
}

export function AccountSourceAuditPage() {
  const { accountId = "", applicationId = "" } = useParams();
  return (
    <SourceAuditForAccount
      accountId={accountId}
      applicationId={applicationId}
    />
  );
}

function SourceAuditForAccount({
  accountId,
  applicationId,
  primary = false,
}: {
  accountId: string;
  applicationId: string;
  primary?: boolean;
}) {
  const [application, setApplication] = useState<Application>();
  const [upload, setUpload] = useState<SourceUpload | null>(null);
  const [discoveredSource, setDiscoveredSource] = useState<WorkerSourceSnapshot | null>(null);
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [findings, setFindings] = useState<SourceAuditFinding[]>([]);
  const [csrfToken, setCsrfToken] = useState<string>();
  const [pending, setPending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [pendingFormData, setPendingFormData] = useState<FormData | null>(null);
  const [error, setError] = useState("");
  const loadSource = useCallback(() =>
    getApplicationSource(accountId, applicationId).then((data) => {
      setUpload(data.upload);
      setDiscoveredSource(data.discoveredSource);
      setFiles(data.files);
      setFindings(data.findings);
    }), [accountId, applicationId]);
  useEffect(() => {
    getApplication(accountId, applicationId).then((data) =>
      setApplication(data.application),
    );
    getSession().then((session) => setCsrfToken(session.csrfToken));
    loadSource();
  }, [accountId, applicationId, loadSource]);
  useEffect(() => {
    if (upload?.status !== "queued" && upload?.status !== "running") return;
    const id = window.setInterval(loadSource, 2500);
    return () => window.clearInterval(id);
  }, [upload?.status, accountId, applicationId, loadSource]);
  if (!application) return <StatusCard title="Loading source audit" />;
  const isRunning = upload?.status === "queued" || upload?.status === "running";
  return (
    <section className="application-detail-layout">
      <ApplicationSideNav
        application={application}
        accountId={accountId}
        primary={primary}
        active="source"
      />
      <div className="application-detail-main">
        <div className="section-heading split">
          <div>
            <h1>Source audit</h1>
            <p>
              Upload source files, a zip archive, or provide a Git URL to review
              Cloudflare architecture and deployment recommendations.
            </p>
          </div>
        </div>
        {upload ? (
          <SourceAuditSummary
            upload={upload}
            files={files}
            findings={findings}
          />
        ) : null}
        <SourceUploadForm
          disabled={!csrfToken || pending || isRunning}
          pending={pending}
          defaultModel={upload?.sourceAiModel ?? "@cf/zai-org/glm-5.2"}
          defaultGitUrl={upload?.gitUrl ?? ""}
          discoveredSource={discoveredSource}
          onSubmit={(formData) => {
            if (!csrfToken) return;
            setError("");
            setPendingFormData(formData);
          }}
        />
        {error ? <div className="card form-error-panel"><p className="form-error">{error}</p><a className="secondary" href="/api/oauth/start">Log in again</a></div> : null}
        {isRunning ? <LoadingButton className="danger" loading={stopping} disabled={!csrfToken} onClick={() => { if (!csrfToken) return; setStopping(true); return cancelApplicationSourceAudit(accountId, applicationId, csrfToken).then(loadSource).finally(() => setStopping(false)); }}>Stop source audit</LoadingButton> : null}
        {pendingFormData ? <SourceAuditCostModal model={String(pendingFormData.get("model") ?? "@cf/zai-org/glm-5.2")} onClose={() => setPendingFormData(null)} onAccept={() => { if (!csrfToken || !pendingFormData) return; const formData = pendingFormData; setPendingFormData(null); setPending(true); setError(""); uploadApplicationSource(accountId, applicationId, formData, csrfToken).then(loadSource).catch((error) => setError(error instanceof Error && error.message === "token_expired" ? "Your Cloudflare token expired. Please log in again." : "Source audit could not be started.")).finally(() => setPending(false)); }} /> : null}
      </div>
    </section>
  );
}

function SourceUploadForm({
  defaultModel,
  defaultGitUrl,
  discoveredSource,
  disabled,
  pending,
  onSubmit,
}: {
  defaultModel: string;
  defaultGitUrl: string;
  discoveredSource: WorkerSourceSnapshot | null;
  disabled: boolean;
  pending: boolean;
  onSubmit: (formData: FormData) => void;
}) {
  const defaultSourceMode = discoveredSource ? "discovered" : defaultGitUrl ? "git" : "upload";
  const [selectedSourceMode, setSelectedSourceMode] = useState<string>();
  const sourceMode = selectedSourceMode === "discovered" && !discoveredSource ? defaultSourceMode : selectedSourceMode ?? defaultSourceMode;
  return (
    <form
      className="card source-upload"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        formData.set("sourceMode", sourceMode);
        onSubmit(formData);
      }}
    >
      <h2>Upload source</h2>
      <p>
        Use source code discovered from Cloudflare Workers by default, or override it with a Git URL or uploaded files.
      </p>
      <p className="form-help">Large files are split into parse-aware review chunks before AI analysis.</p>
      <div className="source-mode-options" role="radiogroup" aria-label="Source audit input">
        <label className={discoveredSource ? "selected" : "disabled"}><input type="radio" name="sourceModeChoice" value="discovered" checked={sourceMode === "discovered"} disabled={!discoveredSource} onChange={() => setSelectedSourceMode("discovered")} /><span><strong>Use discovered Worker source</strong><small>{discoveredSource ? `${discoveredSource.filesCount} files downloaded from ${discoveredSource.workerName}` : "Run an account audit to download Worker source."}</small></span></label>
        <label className={sourceMode === "git" ? "selected" : ""}><input type="radio" name="sourceModeChoice" value="git" checked={sourceMode === "git"} onChange={() => setSelectedSourceMode("git")} /><span><strong>Override with Git URL</strong><small>Fetch a public repository archive for this audit.</small></span></label>
        <label className={sourceMode === "upload" ? "selected" : ""}><input type="radio" name="sourceModeChoice" value="upload" checked={sourceMode === "upload"} onChange={() => setSelectedSourceMode("upload")} /><span><strong>Override with uploaded files</strong><small>Upload a zip or selected source files.</small></span></label>
      </div>
      <label>
        <span>Analysis model</span>
        <select name="model" defaultValue={defaultModel}>{SOURCE_AUDIT_MODELS.map((model) => <option value={model} key={model}>{model}</option>)}</select>
      </label>
      <label className={sourceMode === "git" ? "" : "muted-field"}>
        <span>Git URL</span>
        <input
          name="gitUrl"
          type="url"
          defaultValue={defaultGitUrl}
          placeholder="https://github.com/example/repository"
          disabled={sourceMode !== "git"}
        />
      </label>
      <label className={sourceMode === "upload" ? "" : "muted-field"}>
        <span>Source files or zip</span>
        <input
          name="source"
          type="file"
          multiple
          accept=".zip,.ts,.tsx,.js,.jsx,.json,.jsonc,.toml,.md,.yml,.yaml,.css,.html,.txt"
          disabled={sourceMode !== "upload"}
        />
      </label>
      <LoadingButton className="primary" type="submit" loading={pending} disabled={disabled}>Audit application source code</LoadingButton>
    </form>
  );
}

function SourceAuditCostModal({ model, onAccept, onClose }: { model: string; onAccept: () => void; onClose: () => void }) {
  return createPortal(<div className="modal-backdrop" onClick={onClose}><section className="card recommendation-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}>Close</button><span className="badge medium">AI cost notice</span><h2>Run source audit with Workers AI?</h2><p>This source audit will execute <strong>{model}</strong> inside your Cloudflare account using the Cloudflare AI REST API. The request can incur Workers AI usage costs on that account.</p><p>Continue only if you accept that this AI analysis may generate Cloudflare charges.</p><div className="actions compact"><LoadingButton className="primary" onClick={onAccept}>Accept and start audit</LoadingButton><button className="secondary" onClick={onClose}>Cancel</button></div></section></div>, document.body);
}

function SourceAuditSummary({
  upload,
  files,
  findings,
}: {
  upload: SourceUpload;
  files: SourceFile[];
  findings: SourceAuditFinding[];
}) {
  return (
    <>
      { upload.status !== "completed" ? (
        <SourceAuditProgress upload={upload} />
      ): <></>
      }
      <div className="metrics mini">
        <div className="metric">
          <span>Status</span>
          <strong>{upload.status}</strong>
        </div>
        <div className="metric">
          <span>Files</span>
          <strong>{upload.filesCount}</strong>
        </div>
        <div className="metric">
          <span>Findings</span>
          <strong>{findings.length}</strong>
        </div>
        <div className="metric">
          <span>Uploaded</span>
          <strong className="small-value">
            {formatDate(upload.createdAt)}
          </strong>
        </div>
      </div>
      {upload.gitUrl ? (
        <div className="card">
          <h2>Git source</h2>
          <p>{upload.gitUrl}</p>
        </div>
      ) : null}
      {findings.length ? (
        <SourceFindings findings={findings} />
      ) : upload.status === "completed" ? (
        <div className="card">
          <h2>No source findings</h2>
          <p>No architecture risks were found in the uploaded source sample.</p>
        </div>
      ) : (<></>)}
      {files.length ? (
        <div className="card">
          <h2>Source code</h2>
          <div className="source-file-list">
            {files.map((file) => (
              <details key={file.path}>
                <summary>{file.path}</summary>
                <pre>{file.content}</pre>
              </details>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

function SourceAuditProgress({ upload }: { upload: SourceUpload }) {
  const normalizedProgress = Number.isFinite(Number(upload.progressPercent)) ? Number(upload.progressPercent) : 0;
  const progress = Math.max(2, Math.min(100, normalizedProgress));
  const title = upload.status === "queued" ? "Queued for source review" : upload.status === "failed" ? "Source audit failed" : upload.status === "cancelled" ? "Source audit stopped" : "Reviewing source code";
  const description = upload.status === "failed" ? "The source review stopped before findings could be completed. Check the latest step below, then retry the audit when ready." : upload.status === "cancelled" ? "This source audit was stopped before completion. Start a new review when you want updated code recommendations." : "DashDoctor is loading source files, reviewing Cloudflare architecture patterns, and preparing application-specific recommendations.";
  return (
    <section className="running-audit-card audit-run-progress-card source-audit-progress-card">
      <div className="audit-run-progress-copy">
        <p className="eyebrow">Source audit {upload.status}</p>
        <h1>{title}</h1>
        <p>{description}</p>
        <div className="audit-current-step"><span>Current step</span><strong>{upload.currentStep ?? "Preparing source audit"}</strong></div>
        <div className="progress audit-progress"><div style={{ width: `${progress}%` }} /></div>
      </div>
      <div className="audit-run-progress-panel" aria-label="Source audit progress">
        <div className="audit-progress-orbit" style={{ background: `conic-gradient(#0284c7 0% ${progress}%, #dbeafe ${progress}% 100%)` }}><strong>{Math.round(progress)}%</strong><span>{upload.status}</span></div>
        <div className="audit-progress-steps">
          {sourceAuditProgressStages.map((stage) => <div className={progress >= stage.threshold ? "complete" : "pending"} key={stage.label}><span>{stage.index}</span><strong>{stage.label}</strong></div>)}
        </div>
      </div>
    </section>
  );
}

const sourceAuditProgressStages = [
  { index: "01", label: "Ingest", threshold: 5 },
  { index: "02", label: "Load files", threshold: 25 },
  { index: "03", label: "Review", threshold: 55 },
  { index: "04", label: "Findings", threshold: 85 },
];

function SourceFindings({ findings }: { findings: SourceAuditFinding[] }) {
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("all");
  const [sort, setSort] = useState<{ key: "description" | "file" | "severity" | "title"; direction: "asc" | "desc" }>({ key: "severity", direction: "asc" });
  const [selected, setSelected] = useState<SourceAuditFinding | null>(null);
  const rows = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return findings.filter((finding) => {
      if (severity !== "all" && finding.severity !== severity) return false;
      if (!normalized) return true;
      return [finding.title, finding.description, finding.severity, finding.filePath ?? "", finding.recommendation].some((value) => value.toLowerCase().includes(normalized));
    }).sort((a, b) => compareSourceFindings(a, b, sort));
  }, [findings, query, severity, sort]);
  const sortBy = (key: typeof sort.key) => setSort((current) => current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" });

  return (
    <div className="card">
      <div className="split"><h2>Source findings</h2><select value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="info">Info</option></select></div>
      <div className="table-toolbar"><label className="table-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search source findings" /></label></div>
      <div className="data-table-wrap"><table className="data-table source-findings-table"><thead><tr><th><button className="sort-button" onClick={() => sortBy("title")}>Name {sortIndicator(sort, "title")}</button></th><th><button className="sort-button" onClick={() => sortBy("description")}>Description {sortIndicator(sort, "description")}</button></th><th><button className="sort-button" onClick={() => sortBy("severity")}>Severity {sortIndicator(sort, "severity")}</button></th><th><button className="sort-button" onClick={() => sortBy("file")}>File {sortIndicator(sort, "file")}</button></th></tr></thead><tbody>{rows.length ? rows.map((finding) => <tr className="clickable-row" key={finding.id} onClick={() => setSelected(finding)}><td><strong>{finding.title}</strong></td><td>{shortDescription(finding.description)}</td><td><span className={`badge ${finding.severity}`}>{finding.severity}</span></td><td className="truncate-cell"><span>{finding.filePath ?? "--"}</span></td></tr>) : <tr><td colSpan={4}>No source findings match this filter.</td></tr>}</tbody></table></div>
      {selected ? <SourceFindingModal finding={selected} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}

function SourceFindingModal({ finding, onClose }: { finding: SourceAuditFinding; onClose: () => void }) {
  return createPortal(<div className="modal-backdrop" onClick={onClose}><section className="card recommendation-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}>Close</button><span className={`badge ${finding.severity}`}>{finding.severity}</span><h2>{finding.title}</h2><p>{finding.description}</p><p><strong>File:</strong> {finding.filePath ?? "--"}</p><p><strong>Category:</strong> {finding.category}</p><p><strong>Recommendation:</strong> {finding.recommendation}</p><div className="api-call"><strong>Source:</strong><code>Uploaded application source code</code></div><details><summary>Evidence</summary><pre>{JSON.stringify(finding.evidence, null, 2)}</pre></details></section></div>, document.body);
}

function compareSourceFindings(a: SourceAuditFinding, b: SourceAuditFinding, sort: { key: "description" | "file" | "severity" | "title"; direction: "asc" | "desc" }) {
  const direction = sort.direction === "asc" ? 1 : -1;
  if (sort.key === "severity") return (severityRank(a.severity) - severityRank(b.severity)) * direction || a.title.localeCompare(b.title);
  const aValue = sort.key === "file" ? a.filePath ?? "" : sort.key === "description" ? a.description : a.title;
  const bValue = sort.key === "file" ? b.filePath ?? "" : sort.key === "description" ? b.description : b.title;
  return aValue.localeCompare(bValue) * direction;
}

function severityRank(severity: string) {
  const ranks: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  return ranks[severity] ?? 5;
}

function shortDescription(description: string) {
  return description.length > 120 ? `${description.slice(0, 117)}...` : description;
}

function sortIndicator(sort: { key: string; direction: "asc" | "desc" }, key: string) {
  if (sort.key !== key) return "";
  return sort.direction === "asc" ? "↑" : "↓";
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}
