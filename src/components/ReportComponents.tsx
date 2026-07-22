import { lazy, Suspense, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { Application, AuditRun, Finding, LimitCard, UsageGraph } from "../types";
import { displayResourceType, formatMoney, formatNumber } from "../utils/display";
import { visibleGraphs } from "../utils/graphs";

const LazyGraphCard = lazy(() => import("./GraphCard").then((module) => ({ default: module.GraphCard })));

export function Metrics({ audit }: { audit?: AuditRun }) {
  const summary = audit?.summary;
  return (
    <div className="metrics">
      <div className="metric"><span>Health score</span><strong>{summary?.score ?? "--"}</strong></div>
      <div className="metric"><span>Findings</span><strong>{summary?.findingsCount ?? audit?.findings?.length ?? 0}</strong></div>
      <div className="metric"><span>Zones scanned</span><strong>{summary?.zonesScanned ?? "--"}</strong></div>
      <div className="metric"><span>Workers scanned</span><strong>{summary?.workersScanned ?? "--"}</strong></div>
    </div>
  );
}

export function ActionPlan({ audit }: { audit?: AuditRun }) {
  const actions = audit?.summary?.topActions ?? [];
  if (!actions.length) return null;
  return <AuditInsightTable title="Mountain path" description="Prioritized steps to improve this Cloudflare account first." countLabel={`${actions.length} actions`} items={actions.map((action, index) => ({ id: `${action.title}-${action.resourceName}-${index}`, name: action.title, status: action.severity, statusClass: action.severity, category: action.category, resourceName: action.resourceName, recommendation: action.recommendation, description: action.recommendation }))} />;
}

export function CategoryBreakdown({ audit }: { audit?: AuditRun }) {
  const categories = Object.entries(audit?.summary?.byCategory ?? {});
  if (!categories.length) return null;
  const max = Math.max(1, ...categories.map(([, value]) => value));
  return (
    <div className="card">
      <h2>Finding terrain</h2>
      <p>Where recommendations are concentrated across the audit categories.</p>
      <div className="terrain-bars">
        {categories.map(([category, value]) => <div key={category}><span>{category}</span><i style={{ width: `${(value / max) * 100}%` }} /><strong>{value}</strong></div>)}
      </div>
    </div>
  );
}

export function BillingPanel({ audit }: { audit?: AuditRun }) {
  const billing = audit?.summary?.billing;
  if (!billing || (!billing.subscriptions.length && !billing.totals.length)) return null;
  return (
    <div className="card billing-panel">
      <div className="split"><div><h2>Billing</h2><p>Subscriptions visible to the connected Cloudflare account.</p></div><span>{billing.source}</span></div>
      {billing.totals.length ? <div className="metrics mini">{billing.totals.map((total) => <div className="metric" key={`${total.label}-${total.currency}`}><span>{total.label}</span><strong>{formatMoney(total.amount, total.currency)}</strong></div>)}</div> : null}
      <div className="subscription-list">
        {billing.subscriptions.map((subscription) => <article key={subscription.id}><strong>{subscription.product}</strong><span>{subscription.status ?? "unknown"}</span><small>{subscription.amount && subscription.currency ? formatMoney(subscription.amount, subscription.currency) : "amount unavailable"}{subscription.frequency ? ` · ${subscription.frequency}` : ""}</small></article>)}
      </div>
      {billing.notes.map((note) => <p className="note" key={note}>{note}</p>)}
    </div>
  );
}

export function BestPracticesPanel({ audit }: { audit?: AuditRun }) {
  const checks = audit?.summary?.bestPractices ?? [];
  const visible = checks.filter((check) => check.status !== "not_applicable");
  if (!visible.length) return null;
  const warnings = visible.filter((check) => check.status === "warning" || check.status === "failed");
  return <AuditInsightTable title="Cloudflare best practices" description="Checks informed by Cloudflare skills for Workers, security, observability, storage, and performance." countLabel={`${warnings.length} to review`} items={visible.map((check) => ({ id: check.id, name: check.title, status: check.status, statusClass: check.status, category: check.category, resourceName: check.resourceName, recommendation: check.recommendation, description: check.recommendation, sourceUrl: check.sourceUrl }))} />;
}

type AuditInsightItem = {
  id: string;
  name: string;
  status: string;
  statusClass: string;
  category: string;
  resourceName: string;
  recommendation: string;
  description: string;
  sourceUrl?: string;
};

function AuditInsightTable({ title, description, countLabel, items }: { title: string; description: string; countLabel: string; items: AuditInsightItem[] }) {
  const [selected, setSelected] = useState<AuditInsightItem | null>(null);
  return <div className="card"><div className="split"><div><h2>{title}</h2><p>{description}</p></div><span>{countLabel}</span></div><div className="data-table-wrap"><table className="data-table audit-insight-table"><thead><tr><th>Name</th><th>Description</th><th>Status</th><th>Resource</th></tr></thead><tbody>{items.map((item) => <tr className="clickable-row" key={item.id} onClick={() => setSelected(item)}><td><strong>{item.name}</strong></td><td>{shortDescription(item.description)}</td><td><span className={`badge ${item.statusClass}`}>{item.status}</span></td><td>{item.resourceName}</td></tr>)}</tbody></table></div>{selected ? <AuditInsightModal item={selected} onClose={() => setSelected(null)} /> : null}</div>;
}

function AuditInsightModal({ item, onClose }: { item: AuditInsightItem; onClose: () => void }) {
  return createPortal(<div className="modal-backdrop" onClick={onClose}><section className="card recommendation-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}>Close</button><span className={`badge ${item.statusClass}`}>{item.status}</span><h2>{item.name}</h2><p>{item.description}</p><p><strong>Resource:</strong> {item.resourceName}</p><p><strong>Category:</strong> {item.category}</p><p><strong>Recommendation:</strong> {item.recommendation}</p>{item.sourceUrl ? <a className="secondary" href={item.sourceUrl} target="_blank">Cloudflare docs</a> : null}</section></div>, document.body);
}

export function ErrorPanel({ audit }: { audit?: AuditRun }) {
  const analytics = audit?.summary?.errorAnalytics;
  if (!analytics || (analytics.totalRequests === 0 && analytics.errorRequests === 0 && analytics.logErrorEntries === 0 && analytics.byStatus.length === 0)) return null;
  return (
    <div className="card error-panel">
      <div className="split"><div><h2>Error rate and log entries</h2><p>Based on HTTP analytics error entries, augmented with account audit-log checks when available.</p></div><strong>{(analytics.errorRate * 100).toFixed(2)}%</strong></div>
      <div className="metrics mini">
        <div className="metric"><span>Total requests</span><strong>{formatNumber(analytics.totalRequests)}</strong></div>
        <div className="metric"><span>Error entries</span><strong>{formatNumber(analytics.errorRequests)}</strong></div>
        <div className="metric"><span>Log error entries</span><strong>{formatNumber(analytics.logErrorEntries)}</strong></div>
        <div className="metric"><span>Source</span><strong className="small-value">{analytics.source}</strong></div>
      </div>
      {analytics.byStatus.length ? <CompactBars points={analytics.byStatus.slice(0, 8).map((item) => ({ label: item.status, value: item.count }))} unit="requests" /> : null}
      {analytics.notes.map((note) => <p className="note" key={note}>{note}</p>)}
    </div>
  );
}

export function UsageGraphs({ graphs }: { graphs: UsageGraph[] }) {
  const filtered = visibleGraphs(graphs);
  if (!filtered.length) return null;
  return <div className="graph-grid">{filtered.map((graph) => <Suspense fallback={<div className="card graph-card"><p>Loading graph...</p></div>} key={graph.id}><LazyGraphCard graph={graph} /></Suspense>)}</div>;
}

export function LimitCards({ cards }: { cards: LimitCard[] }) {
  if (!cards.length) return null;
  return (
    <div className="limit-grid">
      {cards.map((card) => {
        const pct = card.limit > 0 ? Math.min(100, (card.current / card.limit) * 100) : 0;
        return <article className="card limit-card" key={card.id}><span>{card.product}</span><h2>{card.label}</h2><strong>{formatNumber(card.current)} / {formatNumber(card.limit)} {card.unit}</strong><div className="progress limit"><div style={{ width: `${pct}%` }} /></div><p>{pct.toFixed(1)}% used. Source: {card.source}.</p>{card.docsUrl ? <a href={card.docsUrl} target="_blank">Limit documentation</a> : null}</article>;
      })}
    </div>
  );
}

export function Findings({ findings, applications = [], accountId, primary = false }: { findings: Finding[]; applications?: Application[]; accountId?: string; primary?: boolean }) {
  const [severity, setSeverity] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: "application" | "description" | "severity" | "title"; direction: "asc" | "desc" }>({ key: "severity", direction: "asc" });
  const [selected, setSelected] = useState<Finding | null>(null);
  void accountId;
  void primary;
  const rows = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const filtered = findings.filter((finding) => {
      if (severity !== "all" && finding.severity !== severity) return false;
      if (!normalized) return true;
      const applicationName = applicationNameForFinding(finding, applications).toLowerCase();
      return [finding.title, finding.description, finding.severity, finding.resourceName, finding.recommendation, applicationName].some((value) => value.toLowerCase().includes(normalized));
    });
    return filtered.sort((a, b) => compareFindings(a, b, applications, sort));
  }, [applications, findings, query, severity, sort]);
  const sortBy = (key: typeof sort.key) => setSort((current) => current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" });
  return <div className="card"><div className="split"><h2>Recommendations</h2><select value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="info">Info</option></select></div><div className="table-toolbar"><label className="table-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search recommendations" /></label></div><div className="data-table-wrap"><table className="data-table recommendations-table"><thead><tr><th><button className="sort-button" onClick={() => sortBy("title")}>Name {sortIndicator(sort, "title")}</button></th><th><button className="sort-button" onClick={() => sortBy("description")}>Description {sortIndicator(sort, "description")}</button></th><th><button className="sort-button" onClick={() => sortBy("severity")}>Severity {sortIndicator(sort, "severity")}</button></th><th><button className="sort-button" onClick={() => sortBy("application")}>Application {sortIndicator(sort, "application")}</button></th></tr></thead><tbody>{rows.length ? rows.map((finding) => <tr className="clickable-row" key={finding.id} onClick={() => setSelected(finding)}><td><strong>{finding.title}</strong></td><td>{shortDescription(finding.description)}</td><td><span className={`badge ${finding.severity}`}>{finding.severity}</span></td><td>{applicationNameForFinding(finding, applications)}</td></tr>) : <tr><td colSpan={4}>No recommendations match this filter.</td></tr>}</tbody></table></div>{selected ? <RecommendationModal finding={selected} onClose={() => setSelected(null)} /> : null}</div>;
}

function isCompatibilityDateFinding(finding: Finding) {
  return finding.title === "Use a recent Workers compatibility date" || (finding.resourceType === "worker" && (finding.title === "Worker compatibility date is old" || finding.evidence.compatibilityDate !== undefined));
}

function applicationNameForFinding(finding: Finding, applications: Application[]) {
  const match = findMatchingApplication(finding, applications);
  if (match) return match.application.name;
  if (finding.resourceType === "account") return "Account";
  return finding.resourceName || "Account";
}

function compareFindings(a: Finding, b: Finding, applications: Application[], sort: { key: "application" | "description" | "severity" | "title"; direction: "asc" | "desc" }) {
  const direction = sort.direction === "asc" ? 1 : -1;
  if (sort.key === "severity") return (severityRank(a.severity) - severityRank(b.severity)) * direction || a.title.localeCompare(b.title);
  const aValue = sort.key === "application" ? applicationNameForFinding(a, applications) : sort.key === "description" ? a.description : a.title;
  const bValue = sort.key === "application" ? applicationNameForFinding(b, applications) : sort.key === "description" ? b.description : b.title;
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

function findMatchingApplication(finding: Finding, applications: Application[]) {
  for (const application of applications) {
    const resource = application.resources.find((item) => {
      if (item.resourceId === finding.resourceId) return true;
      if (item.resourceName === finding.resourceName) return true;
      if (finding.resourceName.startsWith(`${item.resourceName}.`)) return true;
      return false;
    });
    if (resource) return { application, resource };
    if (finding.resourceType === "worker" && (finding.resourceName === application.primaryWorkerName || finding.resourceId === application.primaryWorkerName)) return { application };
  }
  return null;
}

function RecommendationModal({ finding, onClose }: { finding: Finding; onClose: () => void }) {
  const currentValue = currentEvidenceValue(finding.evidence);
  const compatibilityDate = compatibilityDateEvidence(finding);
  const sourceCall = sourceApiCall(finding);
  const modal = <div className="modal-backdrop" onClick={onClose}><section className="card recommendation-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}>Close</button><span className={`badge ${finding.severity}`}>{finding.severity}</span><h2>{finding.title}</h2><p>{finding.description}</p>{compatibilityDate ? <><p><strong>Currently fetched compatibility date:</strong> {compatibilityDate.current}</p><p><strong>Latest available compatibility date:</strong> {compatibilityDate.latest}</p></> : currentValue ? <p><strong>Current value:</strong> {currentValue}</p> : null}<p><strong>Resource:</strong> {finding.resourceName} ({displayResourceType(finding.resourceType)})</p><p><strong>Recommendation:</strong> {finding.recommendation}</p><div className="api-call"><strong>Source API call:</strong><code>{sourceCall}</code></div><details><summary>Evidence</summary><pre>{JSON.stringify(finding.evidence, null, 2)}</pre></details>{finding.docsUrl ? <a className="secondary" href={finding.docsUrl} target="_blank">Cloudflare docs</a> : null}</section></div>;
  return createPortal(modal, document.body);
}

function sourceApiCall(finding: Finding) {
  const account = ":account_id";
  if (finding.evidence.source === "graphql-http-analytics" || finding.title.includes("HTTP error")) return "POST /graphql (viewer.accounts.httpRequestsAdaptiveGroups)";
  if (finding.resourceType === "d1") return `GET /accounts/${account}/d1/database/${finding.evidence.databaseId ?? finding.resourceId}; POST /accounts/${account}/d1/database/${finding.evidence.databaseId ?? finding.resourceId}/query`;
  if (finding.resourceType === "kv") return `GET /accounts/${account}/storage/kv/namespaces/${finding.resourceId}/keys?limit=100`;
  if (finding.resourceType === "ai") return `GET /accounts/${account}/workers/workers (Worker bindings include Workers AI)`;
  if (finding.resourceType === "zone" && finding.title.includes("Always Use HTTPS")) return `GET /zones/${finding.resourceId}/settings/always_use_https`;
  if (finding.resourceType === "zone" && finding.title.includes("SSL")) return `GET /zones/${finding.resourceId}/settings/ssl`;
  if (finding.resourceType === "zone" && finding.title.includes("DNSSEC")) return `GET /zones/${finding.resourceId}/dnssec`;
  if (finding.resourceType === "worker" || finding.title === "Use a recent Workers compatibility date") return `GET /accounts/${account}/workers/workers`;
  if (finding.moduleKey === "billing") return `GET /accounts/${account}/subscriptions`;
  return "Not recorded for this recommendation";
}

function compatibilityDateEvidence(finding: Finding) {
  if (!isCompatibilityDateFinding(finding)) return null;
  const current = typeof finding.evidence.compatibilityDate === "string" ? finding.evidence.compatibilityDate : "Not available in this audit";
  const latest = typeof finding.evidence.latestCompatibilityDate === "string" ? finding.evidence.latestCompatibilityDate : new Date().toISOString().slice(0, 10);
  return { current, latest };
}

function currentEvidenceValue(evidence: Record<string, unknown>) {
  const keys = ["current", "currentValue", "value", "compatibilityDate", "sslMode", "alwaysUseHttps", "dnssecStatus", "environmentVariables", "errorRate", "sizeBytes"];
  for (const key of keys) {
    const value = evidence[key];
    if (value !== undefined && value !== null) return typeof value === "object" ? JSON.stringify(value) : String(value);
  }
  return null;
}

export function CompactBars({ points, unit }: { points: Array<{ label: string; value: number }>; unit: string }) {
  const visiblePoints = points.filter((point) => point.value > 0);
  if (!visiblePoints.length) return null;
  const max = Math.max(1, ...visiblePoints.map((point) => point.value));
  return <div className="compact-bars">{visiblePoints.map((point) => <div className="compact-bar" key={point.label}><span>{point.label}</span><div><i style={{ width: `${(point.value / max) * 100}%` }} /></div><strong>{formatNumber(point.value)} {unit}</strong></div>)}</div>;
}
