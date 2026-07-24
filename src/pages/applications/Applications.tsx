import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams } from "react-router";
import { ApplicationTable, type SourceAuditStatus } from "../../components/ApplicationComponents";
import { BulkSourceAuditAction } from "../../components/BulkSourceAuditAction";
import { FirstAuditPrompt, StatusCard } from "../../components/LoadingStates";
import { LoadingButton } from "../../components/LoadingButton";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { createApplicationWithSource, getSession, listApplications, listFindings, listSourceUploads } from "../../lib/api";
import type { Application, Finding, SessionResponse, SourceUploadListItem } from "../../types";
import { buildApplicationRecommendationCounts } from "../../utils/applicationRecommendations";

const DEFAULT_SOURCE_AUDIT_MODEL = "@cf/zai-org/glm-5.2";

export function ApplicationsPreview({ accountId, primary }: { accountId: string; primary: boolean }) {
  const [applications, setApplications] = useState<Application[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [sourceUploads, setSourceUploads] = useState<SourceUploadListItem[]>([]);
  useEffect(() => { Promise.all([listApplications(accountId), listFindings(accountId), listSourceUploads(accountId)]).then(([applicationData, findingData, sourceData]) => { setApplications(applicationData.applications); setFindings(findingData.findings); setSourceUploads(sourceData.uploads); }).catch(() => { setApplications([]); setFindings([]); setSourceUploads([]); }); }, [accountId]);
  if (!applications.length) return null;
  const recommendationCounts = buildApplicationRecommendationCounts(applications, findings);
  const sourceAuditStatus = buildSourceAuditStatus(sourceUploads);
  return (
    <div className="card">
      <div className="split"><div><h2>Applications</h2><p>Worker-first applications discovered from the latest audits.</p></div><Link className="secondary" to={primary ? "/applications" : `/accounts/${accountId}/applications`}>View all</Link></div>
      <ApplicationTable applications={applications.slice(0, 4)} accountId={accountId} primary={primary} recommendationCounts={recommendationCounts} sourceAuditStatus={sourceAuditStatus} />
    </div>
  );
}

export function PrimaryApplicationsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading applications" />;
  if (!primary.account) return <FirstAuditPrompt href="/audits/new" />;
  return <ApplicationsForAccount accountId={primary.account.accountId} primary />;
}

export function ApplicationsPage() {
  const { accountId = "" } = useParams();
  return <ApplicationsForAccount accountId={accountId} />;
}

export function ApplicationsForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [applications, setApplications] = useState<Application[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [sourceUploads, setSourceUploads] = useState<SourceUploadListItem[]>([]);
  const [query, setQuery] = useState("");
  const [session, setSession] = useState<SessionResponse>();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [pendingFormData, setPendingFormData] = useState<FormData | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const navigate = useNavigate();
  useEffect(() => { Promise.all([listApplications(accountId), listFindings(accountId), listSourceUploads(accountId)]).then(([applicationData, findingData, sourceData]) => { setApplications(applicationData.applications); setFindings(findingData.findings); setSourceUploads(sourceData.uploads); }); }, [accountId]);
  useEffect(() => { getSession().then(setSession).catch(() => setSession({ authenticated: false })); }, []);
  const recommendationCounts = useMemo(() => buildApplicationRecommendationCounts(applications, findings), [applications, findings]);
  const sourceAuditStatus = useMemo(() => buildSourceAuditStatus(sourceUploads), [sourceUploads]);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return applications;
    return applications.filter((application) => {
      const resourceMatches = application.resources.some((resource) => [resource.resourceName, resource.resourceType, resource.bindingName].some((value) => value?.toLowerCase().includes(normalized)));
      return [application.name, application.primaryWorkerName, application.discoveryConfidence].some((value) => value.toLowerCase().includes(normalized)) || resourceMatches;
    });
  }, [applications, query]);
  return (
    <section>
      <div className="section-heading split"><div><h1>Applications</h1><p>Applications discovered from Workers, routes, domains, service references, and bindings.</p></div><div className="actions compact"><BulkSourceAuditAction accountId={accountId} /><button className="primary" disabled={!session?.csrfToken || pending} onClick={() => { setFormError(""); setShowCreateModal(true); }}>Create from source</button><Link className="secondary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Refresh discovery</Link></div></div>
      {!applications.length ? <FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <><div className="table-toolbar"><label className="table-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search applications" /></label></div><ApplicationTable applications={filtered} accountId={accountId} primary={primary} recommendationCounts={recommendationCounts} sourceAuditStatus={sourceAuditStatus} emptyText="No applications match your search." /></>}
      {showCreateModal ? <CreateApplicationFromSourceModal applications={applications} disabled={!session?.csrfToken || pending} error={formError} pending={pending} onClose={() => setShowCreateModal(false)} onSubmit={(formData) => { const error = validateCreateApplicationForm(formData, applications); if (error) { setFormError(error); return; } setFormError(""); setShowCreateModal(false); setPendingFormData(formData); }} /> : null}
      {pendingFormData ? <CreateApplicationCostModal model={String(pendingFormData.get("model") ?? DEFAULT_SOURCE_AUDIT_MODEL)} onClose={() => setPendingFormData(null)} onAccept={() => { if (!session?.csrfToken || !pendingFormData) return; const formData = pendingFormData; setPendingFormData(null); setPending(true); return createApplicationWithSource(accountId, formData, session.csrfToken).then((result) => navigate(primary ? `/applications/${result.application.id}/source` : `/accounts/${accountId}/applications/${result.application.id}/source`)).catch((error) => { setFormError(messageForCreateError(error)); setShowCreateModal(true); }).finally(() => setPending(false)); }} /> : null}
    </section>
  );
}

function CreateApplicationFromSourceModal(props: { applications: Application[]; disabled: boolean; error: string; pending: boolean; onClose: () => void; onSubmit: (formData: FormData) => void }) {
  return createPortal(<div className="modal-backdrop" onClick={props.onClose}><section className="card recommendation-modal create-application-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={props.onClose}>Close</button><CreateApplicationFromSourceForm {...props} /></section></div>, document.body);
}

function CreateApplicationFromSourceForm({ applications, disabled, error, pending, onSubmit }: { applications: Application[]; disabled: boolean; error: string; pending: boolean; onSubmit: (formData: FormData) => void }) {
  return (
    <form className="source-upload create-application-source" onSubmit={(event) => { event.preventDefault(); const formData = new FormData(event.currentTarget); formData.set("model", DEFAULT_SOURCE_AUDIT_MODEL); onSubmit(formData); }}>
      <div className="split"><div><h2>Create application from source</h2><p>Upload a zipped source tree or provide a Git URL. DashDoctor will create the application and start a source audit immediately.</p></div><span>{applications.length} existing</span></div>
      {error ? <p className="form-error">{error} {error.includes("expired") ? <a href="/api/oauth/start">Log in again</a> : null}</p> : null}
      <label><span>Application name</span><input name="applicationName" type="text" placeholder="my-worker-api" maxLength={120} required /></label>
      <div className="dual-source-fields">
        <label><span>Zip file of source code</span><input name="source" type="file" accept=".zip,application/zip" /></label>
        <label><span>Git URL to clone</span><input name="gitUrl" type="url" placeholder="https://github.com/example/repository" /></label>
      </div>
      <p className="note">Choose either a zip file or a Git URL, not both. Application names must be unique in this Cloudflare account.</p>
      <LoadingButton className="primary" type="submit" loading={pending} disabled={disabled}>Create and audit application</LoadingButton>
    </form>
  );
}

function validateCreateApplicationForm(formData: FormData, applications: Application[]) {
  const name = String(formData.get("applicationName") ?? "").trim();
  const gitUrl = String(formData.get("gitUrl") ?? "").trim();
  const file = formData.get("source");
  const hasZip = file instanceof File && Boolean(file.name);
  if (!name) return "Application name is required.";
  if (applications.some((application) => application.name.toLowerCase() === name.toLowerCase())) return "Application name must be unique.";
  if (hasZip && gitUrl) return "Choose either a zip file or a Git URL, not both.";
  if (!hasZip && !gitUrl) return "Upload a source zip or enter a Git URL.";
  if (hasZip && file instanceof File && !file.name.toLowerCase().endsWith(".zip")) return "Source upload must be a zip file.";
  return "";
}

function CreateApplicationCostModal({ model, onAccept, onClose }: { model: string; onAccept: () => void; onClose: () => void }) {
  return createPortal(<div className="modal-backdrop" onClick={onClose}><section className="card recommendation-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}>Close</button><span className="badge medium">AI cost notice</span><h2>Run source audit with Workers AI?</h2><p>This source audit will execute <strong>{model}</strong> inside your Cloudflare account using the Cloudflare AI REST API. The request can incur Workers AI usage costs on that account.</p><p>Continue only if you accept that this AI analysis may generate Cloudflare charges.</p><div className="actions compact"><LoadingButton className="primary" onClick={onAccept}>Accept and create application</LoadingButton><button className="secondary" onClick={onClose}>Cancel</button></div></section></div>, document.body);
}

function messageForCreateError(error: unknown) {
  if (!(error instanceof Error)) return "Application could not be created.";
  if (error.message === "application_name_not_unique") return "Application name must be unique.";
  if (error.message === "choose_zip_or_git_url") return "Choose either a zip file or a Git URL, not both.";
  if (error.message === "source_required") return "Upload a source zip or enter a Git URL.";
  if (error.message === "invalid_git_url") return "Enter a valid HTTP or HTTPS Git URL.";
  if (error.message === "zip_required") return "Source upload must be a zip file.";
  if (error.message === "no_source_files") return "No supported source files were found in the zip archive.";
  if (error.message === "token_expired") return "Your Cloudflare token expired. Please log in again.";
  return error.message;
}

function buildSourceAuditStatus(uploads: SourceUploadListItem[]) {
  const statuses: Record<string, SourceAuditStatus> = {};
  for (const upload of uploads) {
    if (statuses[upload.applicationId]) continue;
    statuses[upload.applicationId] = upload.status === "completed" ? "completed" : upload.status === "failed" ? "failed" : "pending";
  }
  return statuses;
}
