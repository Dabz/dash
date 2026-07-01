import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { FirstAuditPrompt, EmptyState, StatusCard } from "../components/LoadingStates";
import { LimitCards, UsageGraphs } from "../components/ReportComponents";
import { usePrimaryAccount } from "../hooks/usePrimaryAccount";
import { listAudits } from "../lib/api";
import type { AuditRun } from "../types";
import { visibleGraphs } from "../utils/graphs";

type ProductLimitRow = { product: string; resource: string; metric: string; current: number; limit: number; unit: string; note?: string };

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
  return <section><div className="section-heading split"><div><h1>Limits</h1><p>Track usage against product limits and derived operating thresholds from the latest audit.</p></div><Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Refresh audit</Link></div>{!latest ? <FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <><LimitCards cards={limitCards} /><ProductResourceLimits audit={latest} /></>}<UsageGraphs graphs={limitGraphs} /></section>;
}

function ProductResourceLimits({ audit }: { audit: AuditRun }) {
  const rows = productLimitRows(audit);
  if (!rows.length) return null;
  return <div className="card"><h2>Product resource limits</h2><p>Limit posture for D1 databases, Durable Objects, KV namespaces, and AI Gateway controls from the latest audit.</p><div className="data-table-wrap"><table className="data-table product-limit-table"><thead><tr><th>Product</th><th>Resource</th><th>Metric</th><th>Usage</th><th>Limit</th><th>Graph</th></tr></thead><tbody>{rows.map((row) => { const pct = row.limit > 0 ? Math.min(100, (row.current / row.limit) * 100) : 0; return <tr key={`${row.product}:${row.resource}:${row.metric}`}><td>{row.product}</td><td>{row.resource}</td><td>{row.metric}{row.note ? <small className="resource-id">{row.note}</small> : null}</td><td>{formatLimitValue(row.current, row.unit)}</td><td>{formatLimitValue(row.limit, row.unit)}</td><td><div className="limit-cell"><div className="progress limit"><div style={{ width: `${pct}%` }} /></div><span>{pct.toFixed(1)}%</span></div></td></tr>; })}</tbody></table></div></div>;
}

function productLimitRows(audit: AuditRun): ProductLimitRow[] {
  const rows: ProductLimitRow[] = [];
  for (const database of audit.summary?.d1Databases ?? []) {
    if (typeof database.sizeBytes === "number") rows.push({ product: "D1", resource: database.name, metric: "Storage", current: database.sizeBytes, limit: database.sizeLimitBytes, unit: "bytes" });
  }
  for (const durable of audit.summary?.durableObjects ?? []) {
    const storedBytes = durable.metrics?.storedBytes;
    if (typeof storedBytes === "number") rows.push({ product: "Durable Objects", resource: durable.name, metric: "Storage", current: storedBytes, limit: durable.storageLimitBytes, unit: "bytes", note: durable.metrics?.scope === "account" ? "Account-scope metric" : undefined });
  }
  for (const namespace of audit.summary?.kvNamespaces ?? []) {
    if (typeof namespace.keyCount === "number") rows.push({ product: "Workers KV", resource: namespace.name, metric: "Sampled keys", current: namespace.keyCount, limit: 100, unit: "keys", note: "100-key audit sample window" });
  }
  for (const gateway of audit.summary?.aiGateways ?? []) {
    rows.push({ product: "AI Gateway", resource: gateway.name, metric: "Spend limits", current: gateway.spendLimitsEnabled ? 1 : 0, limit: 1, unit: "configured" });
    rows.push({ product: "AI Gateway", resource: gateway.name, metric: "Rate limits", current: gateway.rateLimitingEnabled ? 1 : 0, limit: 1, unit: "configured" });
  }
  return rows;
}

function formatLimitValue(value: number, unit: string) {
  if (unit === "bytes") return formatBytes(value);
  if (unit === "configured") return value ? "Configured" : "Not configured";
  return `${Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} kB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
