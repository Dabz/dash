import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { FirstAuditPrompt, EmptyState, StatusCard } from "../components/LoadingStates";
import { LimitCards, UsageGraphs } from "../components/ReportComponents";
import { usePrimaryAccount } from "../hooks/usePrimaryAccount";
import { listAudits } from "../lib/api";
import type { AuditRun } from "../types";
import { visibleGraphs } from "../utils/graphs";

export function LimitsPage() {
  const { accountId = "" } = useParams();
  return <LimitsForAccount accountId={accountId} />;
}

export function PrimaryLimitsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading limits" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <LimitsForAccount accountId={primary.account.accountId} primary />;
}

function LimitsForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [audits, setAudits] = useState<AuditRun[]>([]);
  useEffect(() => { listAudits(accountId).then((data) => setAudits(data.audits)); }, [accountId]);
  const latest = audits[0];
  const limitCards = (latest?.summary?.limitCards ?? []).filter((card) => card.current > 0);
  const limitGraphs = visibleGraphs(latest?.summary?.usageGraphs ?? []).filter((graph) => graph.id.includes("worker") || graph.id.includes("dns") || graph.id.includes("error"));
  return <section><div className="section-heading split"><div><h1>Limits</h1><p>Track usage against product limits and derived operating thresholds from the latest audit.</p></div><Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Refresh audit</Link></div>{!latest ? <FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <LimitCards cards={limitCards} />}<UsageGraphs graphs={limitGraphs} /></section>;
}
