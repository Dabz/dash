import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { ApplicationTable, type SourceAuditStatus } from "../../components/ApplicationComponents";
import { FirstAuditPrompt, StatusCard } from "../../components/LoadingStates";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { listApplications, listFindings, listSourceUploads } from "../../lib/api";
import type { Application, Finding, SourceUploadListItem } from "../../types";
import { buildApplicationRecommendationCounts } from "../../utils/applicationRecommendations";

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
  useEffect(() => { Promise.all([listApplications(accountId), listFindings(accountId), listSourceUploads(accountId)]).then(([applicationData, findingData, sourceData]) => { setApplications(applicationData.applications); setFindings(findingData.findings); setSourceUploads(sourceData.uploads); }); }, [accountId]);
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
      <div className="section-heading split"><div><h1>Applications</h1><p>Applications discovered from Workers, routes, domains, service references, and bindings.</p></div><Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Refresh discovery</Link></div>
      {!applications.length ? <FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <><div className="table-toolbar"><label className="table-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search applications" /></label></div><ApplicationTable applications={filtered} accountId={accountId} primary={primary} recommendationCounts={recommendationCounts} sourceAuditStatus={sourceAuditStatus} emptyText="No applications match your search." /></>}
    </section>
  );
}

function buildSourceAuditStatus(uploads: SourceUploadListItem[]) {
  const statuses: Record<string, SourceAuditStatus> = {};
  for (const upload of uploads) {
    if (statuses[upload.applicationId]) continue;
    statuses[upload.applicationId] = upload.status === "completed" ? "completed" : upload.status === "failed" ? "failed" : "pending";
  }
  return statuses;
}
