import { useEffect, useState } from "react";
import { Link } from "react-router";
import { AuditRow } from "../components/AuditRow";
import { ApplicationTable } from "../components/ApplicationComponents";
import { EmptyState, StatusCard } from "../components/LoadingStates";
import { Findings } from "../components/ReportComponents";
import { usePrimaryAccount } from "../hooks/usePrimaryAccount";
import { listApplications, listAudits, listFindings } from "../lib/api";
import type { Application, AuditRun, Finding } from "../types";
import { buildApplicationRecommendationCounts } from "../utils/applicationRecommendations";

export function RecentsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading recents" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <RecentsForAccount accountId={primary.account.accountId} />;
}

function RecentsForAccount({ accountId }: { accountId: string }) {
  const [audits, setAudits] = useState<AuditRun[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);

  useEffect(() => {
    Promise.all([
      listAudits(accountId),
      listApplications(accountId),
      listFindings(accountId),
    ]).then(([auditData, applicationData, findingData]) => {
      setAudits(auditData.audits.slice(0, 5));
      setApplications(applicationData.applications.slice(0, 6));
      setFindings(findingData.findings);
    });
  }, [accountId]);
  const recommendationCounts = buildApplicationRecommendationCounts(applications, findings);

  return (
    <section>
      <div className="section-heading split">
        <div>
          <h1>Recents</h1>
          <p>Jump back into recent audits, discovered applications, and recommendations.</p>
        </div>
        <Link className="primary" to="/audits/new">Start audit</Link>
      </div>

      <div className="card">
        <div className="split"><h2>Recent audits</h2><Link className="secondary" to="/audits">View all</Link></div>
        {!audits.length ? <p>No audits yet.</p> : audits.map((audit) => <AuditRow key={audit.id} audit={audit} accountId={accountId} primary />)}
      </div>

      {applications.length ? (
        <div className="card">
          <div className="split"><h2>Recent applications</h2><Link className="secondary" to="/applications">View all</Link></div>
          <ApplicationTable applications={applications} accountId={accountId} primary recommendationCounts={recommendationCounts} />
        </div>
      ) : null}

      {findings.length ? <Findings findings={findings.slice(0, 6)} applications={applications} accountId={accountId} primary /> : null}
    </section>
  );
}
