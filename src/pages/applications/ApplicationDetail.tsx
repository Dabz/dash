import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApplicationSideNav } from "../../components/ApplicationComponents";
import { AuditRow } from "../../components/AuditRow";
import { StatusCard } from "../../components/LoadingStates";
import { Findings } from "../../components/ReportComponents";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { getApplication, getApplicationSource } from "../../lib/api";
import type { Application, AuditRun, Finding, SourceUpload } from "../../types";
import { displayResourceType } from "../../utils/display";
import { productResourceHref } from "../../utils/productRoutes";

export function ApplicationDetailPage() {
  const { applicationId = "" } = useParams();
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading application" />;
  if (!primary.account) return <StatusCard title="Loading application" />;
  return <ApplicationDetailForAccount accountId={primary.account.accountId} applicationId={applicationId} primary />;
}

export function AccountApplicationDetailPage() {
  const { accountId = "", applicationId = "" } = useParams();
  return <ApplicationDetailForAccount accountId={accountId} applicationId={applicationId} />;
}

export function ApplicationDetailForAccount({ accountId, applicationId, primary = false }: { accountId: string; applicationId: string; primary?: boolean }) {
  const [application, setApplication] = useState<Application>();
  const [findings, setFindings] = useState<Finding[]>([]);
  const [audits, setAudits] = useState<AuditRun[]>([]);
  const [sourceUpload, setSourceUpload] = useState<SourceUpload | null>();
  useEffect(() => { getApplication(accountId, applicationId).then((data) => { setApplication(data.application); setFindings(data.findings); setAudits(data.audits); }); getApplicationSource(accountId, applicationId).then((data) => setSourceUpload(data.upload)).catch(() => setSourceUpload(null)); }, [accountId, applicationId]);
  if (!application) return <StatusCard title="Loading application" />;
  const domain = application.resources.find((resource) => resource.resourceType === "domain");
  return (
    <section className="application-detail-layout">
      <ApplicationSideNav application={application} accountId={accountId} primary={primary} active="overview" />
      <div className="application-detail-main">
        <div className="section-heading split" id="overview"><div><h1>{application.name}</h1><p>Primary Worker: {application.primaryWorkerName}. {domain ? <>Domain: {domain.resourceName}. </> : null}Discovery confidence: {application.discoveryConfidence}.</p></div>{sourceUpload === null ? <Link className="primary" to={primary ? `/applications/${application.id}/source` : `/accounts/${accountId}/applications/${application.id}/source`}>Audit source code</Link> : null}</div>
        {sourceUpload === null ? <div className="notice-banner"><strong>Improve this review with source code</strong><p>Upload a zip or Git URL so DashDoctor can audit the application source for cost, primitive selection, and security recommendations.</p><Link className="secondary" to={primary ? `/applications/${application.id}/source` : `/accounts/${accountId}/applications/${application.id}/source`}>Upload source code</Link></div> : null}
        <div className="card" id="resources"><h2>Resources</h2><ResourceTable application={application} accountId={accountId} primary={primary} /></div>
        <div id="recommendations"><Findings findings={findings} applications={[application]} accountId={accountId} primary={primary} /></div>
        <div className="card" id="audits"><h2>Related audits</h2>{audits.slice(0, 8).map((audit) => <AuditRow key={audit.id} audit={audit} accountId={accountId} primary={primary} />)}</div>
      </div>
    </section>
  );
}

function ResourceTable({ application, accountId, primary }: { application: Application; accountId: string; primary: boolean }) {
  return (
    <div className="data-table-wrap">
      <table className="data-table resource-table">
        <thead>
          <tr><th>Name</th><th>Type</th><th>Binding</th><th>Confidence</th><th>ID</th></tr>
        </thead>
        <tbody>
          {application.resources.map((resource) => {
            const href = productResourceHref(resource.resourceType, application.id, resource.resourceId, accountId, primary);
            return <tr key={resource.id}><td>{href ? <Link to={href}>{resource.resourceName}</Link> : resource.resourceName}</td><td>{displayResourceType(resource.resourceType)}</td><td>{resource.bindingName ?? "--"}</td><td>{resource.relationshipConfidence}</td><td className="truncate-cell"><span>{resource.resourceId}</span></td></tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}
