import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApplicationCard } from "../../components/ApplicationComponents";
import { FirstAuditPrompt, StatusCard } from "../../components/LoadingStates";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { listApplications } from "../../lib/api";
import type { Application } from "../../types";

export function ApplicationsPreview({ accountId, primary }: { accountId: string; primary: boolean }) {
  const [applications, setApplications] = useState<Application[]>([]);
  useEffect(() => { listApplications(accountId).then((data) => setApplications(data.applications)).catch(() => setApplications([])); }, [accountId]);
  if (!applications.length) return null;
  return (
    <div className="card">
      <div className="split"><div><h2>Applications</h2><p>Worker-first applications discovered from the latest audits.</p></div><Link className="secondary" to={primary ? "/applications" : `/accounts/${accountId}/applications`}>View all</Link></div>
      <div className="application-grid compact">{applications.slice(0, 4).map((application) => <ApplicationCard application={application} accountId={accountId} primary={primary} key={application.id} />)}</div>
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
  useEffect(() => { listApplications(accountId).then((data) => setApplications(data.applications)); }, [accountId]);
  return (
    <section>
      <div className="section-heading split"><div><h1>Applications</h1><p>Applications discovered from Workers, routes, domains, service references, and bindings.</p></div><Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Refresh discovery</Link></div>
      {!applications.length ? <FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <div className="application-grid">{applications.map((application) => <ApplicationCard application={application} accountId={accountId} primary={primary} key={application.id} />)}</div>}
    </section>
  );
}
