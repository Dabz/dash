import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import type { Application, AuditRun, Finding, LimitCard, UsageGraph } from "../types";
import { displayResourceType, formatMoney, formatNumber } from "../utils/display";
import { visibleGraphs } from "../utils/graphs";
import { productKindForResource } from "../utils/productRoutes";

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
  return (
    <div className="card action-plan">
      <div className="split"><div><h2>Mountain path</h2><p>Prioritized steps to improve this Cloudflare account first.</p></div><span>{actions.length} actions</span></div>
      <div className="action-list">
        {actions.map((action, index) => (
          <article className="action-item" key={`${action.title}-${action.resourceName}`}>
            <b>{index + 1}</b>
            <div><span className={`badge ${action.severity}`}>{action.severity}</span><h3>{action.title}</h3><p>{action.resourceName} · {action.category}</p><p>{action.recommendation}</p></div>
          </article>
        ))}
      </div>
    </div>
  );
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
  return (
    <div className="card best-practices-panel">
      <div className="split"><div><h2>Cloudflare best practices</h2><p>Checks informed by Cloudflare skills for Workers, security, observability, storage, and performance.</p></div><span>{warnings.length} to review</span></div>
      <div className="best-practice-list">
        {visible.map((check) => <article className={check.status} key={check.id}><span>{check.status}</span><div><strong>{check.title}</strong><p>{check.resourceName} · {check.category}</p><p>{check.recommendation}</p></div></article>)}
      </div>
    </div>
  );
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
  const [selected, setSelected] = useState<Finding | null>(null);
  const navigate = useNavigate();
  const filtered = severity === "all" ? findings : findings.filter((finding) => finding.severity === severity);
  return <div className="card"><div className="split"><h2>Recommendations</h2><select value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="info">Info</option></select></div>{!filtered.length ? <p>No findings for this filter.</p> : filtered.map((finding) => {
    const href = recommendationHref(finding, applications, accountId, primary);
    const activate = () => { if (href) navigate(href); else setSelected(finding); };
    return <article className={`finding ${href ? "clickable" : ""}`} key={finding.id} role="button" tabIndex={0} onClick={activate} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } }}><span className={`badge ${finding.severity}`}>{finding.severity}</span><h3>{finding.title}</h3><p>{finding.description}</p><p><strong>Resource:</strong> {finding.resourceName} ({displayResourceType(finding.resourceType)})</p><p><strong>Recommendation:</strong> {finding.recommendation}</p>{href ? <small className="recommendation-action">Open relevant page</small> : <small className="recommendation-action">View details</small>}</article>;
  })}{selected ? <RecommendationModal finding={selected} onClose={() => setSelected(null)} /> : null}</div>;
}

function recommendationHref(finding: Finding, applications: Application[], accountId: string | undefined, primary: boolean) {
  if (!accountId) return null;
  const match = findMatchingApplication(finding, applications);
  if (!match) return null;
  const base = primary ? `/applications/${match.application.id}` : `/accounts/${accountId}/applications/${match.application.id}`;
  if (match.resource) {
    const product = productKindForResource(match.resource.resourceType);
    if (product) return `${base}/${product}/${match.resource.resourceId}`;
  }
  return base;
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
  const modal = <div className="modal-backdrop" onClick={onClose}><section className="card recommendation-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}>Close</button><span className={`badge ${finding.severity}`}>{finding.severity}</span><h2>{finding.title}</h2><p>{finding.description}</p>{currentValue ? <p><strong>Current value:</strong> {currentValue}</p> : null}<p><strong>Resource:</strong> {finding.resourceName} ({displayResourceType(finding.resourceType)})</p><p><strong>Recommendation:</strong> {finding.recommendation}</p><details><summary>Evidence</summary><pre>{JSON.stringify(finding.evidence, null, 2)}</pre></details>{finding.docsUrl ? <a className="secondary" href={finding.docsUrl} target="_blank">Cloudflare docs</a> : null}</section></div>;
  return createPortal(modal, document.body);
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
