import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApplicationsPreview } from "../applications/Applications";
import { AuditRow } from "../../components/AuditRow";
import { BulkSourceAuditAction } from "../../components/BulkSourceAuditAction";
import { FirstAuditPrompt } from "../../components/LoadingStates";
import { Metrics, UsageGraphs } from "../../components/ReportComponents";
import { getAccount, listAudits } from "../../lib/api";
import type { AccountConnection, AuditRun } from "../../types";

export function AccountOverview() {
  const { accountId = "" } = useParams();
  return <AccountOverviewForAccount accountId={accountId} />;
}

export function AccountOverviewForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [account, setAccount] = useState<AccountConnection>();
  const [audits, setAudits] = useState<AuditRun[]>([]);
  useEffect(() => {
    Promise.all([getAccount(accountId), listAudits(accountId)]).then(([accountData, auditData]) => {
      setAccount(accountData.account);
      setAudits(auditData.audits);
    });
  }, [accountId]);
  const latest = audits[0];
  if (!latest) return <FirstAuditPrompt accountName={account?.accountName} href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} />;
  return (
    <section>
      <div className="section-heading split">
        <div><h1>{account?.accountName ?? "Account"}</h1><p>Review consumption, security, cost, deployment, and product limit signals.</p></div>
        <div className="actions compact"><BulkSourceAuditAction accountId={accountId} /><Link className="secondary" to={primary ? "/settings" : `/accounts/${accountId}/settings`}>Settings</Link><Link className="secondary" to={primary ? "/limits" : `/accounts/${accountId}/limits`}>Limits</Link><Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Start audit</Link></div>
      </div>
      <Metrics audit={latest} />
      <ApplicationsPreview accountId={accountId} primary={primary} />
      {latest?.summary?.usageGraphs ? <UsageGraphs graphs={latest.summary.usageGraphs.slice(0, 4)} /> : null}
      <div className="card"><h2>Recent audits</h2>{audits.map((audit) => <AuditRow key={audit.id} audit={audit} accountId={accountId} primary={primary} />)}</div>
    </section>
  );
}
