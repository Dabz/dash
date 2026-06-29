import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApplicationGraph, ApplicationSideNav } from "../../components/ApplicationComponents";
import { AuditRow } from "../../components/AuditRow";
import { StatusCard } from "../../components/LoadingStates";
import { Findings } from "../../components/ReportComponents";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { getApplication } from "../../lib/api";
import type { Application, AuditRun, Finding } from "../../types";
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
  useEffect(() => { getApplication(accountId, applicationId).then((data) => { setApplication(data.application); setFindings(data.findings); setAudits(data.audits); }); }, [accountId, applicationId]);
  if (!application) return <StatusCard title="Loading application" />;
  return (
    <section className="application-detail-layout">
      <ApplicationSideNav application={application} accountId={accountId} primary={primary} active="overview" />
      <div className="application-detail-main">
        <div className="section-heading split" id="overview"><div><h1>{application.name}</h1><p>Primary Worker: {application.primaryWorkerName}. Discovery confidence: {application.discoveryConfidence}.</p></div><Link className="secondary" to={primary ? "/applications" : `/accounts/${accountId}/applications`}>Applications</Link></div>
        <div id="graph"><ApplicationGraph application={application} /></div>
        <div className="card" id="resources"><h2>Resources</h2><div className="resource-list">{application.resources.map((resource) => <article key={resource.id}><div>{productResourceHref(resource.resourceType, application.id, resource.resourceId, accountId, primary) ? <Link to={productResourceHref(resource.resourceType, application.id, resource.resourceId, accountId, primary)!}><strong>{resource.resourceName}</strong></Link> : <strong>{resource.resourceName}</strong>}<small className="resource-id">ID: {resource.resourceId}</small></div><span>{displayResourceType(resource.resourceType)}</span><small>{resource.relationshipConfidence}{resource.bindingName ? <> · binding: {productResourceHref(resource.resourceType, application.id, resource.resourceId, accountId, primary) ? <Link to={productResourceHref(resource.resourceType, application.id, resource.resourceId, accountId, primary)!}>{resource.bindingName}</Link> : resource.bindingName}</> : ""}</small></article>)}</div></div>
        <div id="recommendations"><Findings findings={findings} applications={[application]} accountId={accountId} primary={primary} /></div>
        <div className="card" id="audits"><h2>Related audits</h2>{audits.slice(0, 8).map((audit) => <AuditRow key={audit.id} audit={audit} accountId={accountId} primary={primary} />)}</div>
      </div>
    </section>
  );
}
