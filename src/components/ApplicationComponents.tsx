import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { Application } from "../types";
import type { ApplicationRecommendationCounts } from "../utils/applicationRecommendations";
import { displayResourceType } from "../utils/display";
import { type ProductKind, productResourceHref } from "../utils/productRoutes";

type ApplicationSortKey = "name" | "primaryWorkerName" | "codeAudit" | "recommendations" | "highOrMore" | "resources" | "confidence" | "lastSeenAt";
type SortDirection = "asc" | "desc";

export function ApplicationCard({ application, accountId, primary, sourceAuditStatus }: { application: Application; accountId: string; primary: boolean; sourceAuditStatus?: SourceAuditStatus }) {
  const href = primary ? `/applications/${application.id}` : `/accounts/${accountId}/applications/${application.id}`;
  return <Link className="card application-card" to={href}><span>{application.discoveryConfidence}</span><strong>{application.name}</strong><p>{application.resources.length} resources · {application.graph.edges.length} relationships</p>{sourceAuditStatus === undefined ? null : <small className={`source-status ${sourceAuditStatus}`}>{sourceAuditLabel(sourceAuditStatus)}</small>}</Link>;
}

export type SourceAuditStatus = "completed" | "failed" | "missing" | "pending";

export function ApplicationTable({ applications, accountId, primary, recommendationCounts = {}, sourceAuditStatus, emptyText = "No applications found." }: { applications: Application[]; accountId: string; primary: boolean; recommendationCounts?: ApplicationRecommendationCounts; sourceAuditStatus?: Record<string, SourceAuditStatus>; emptyText?: string }) {
  const showSourceAudit = Boolean(sourceAuditStatus);
  const [sort, setSort] = useState<{ key: ApplicationSortKey; direction: SortDirection }>({ key: "name", direction: "asc" });
  const sortedApplications = useMemo(() => sortApplications(applications, sort.key, sort.direction, recommendationCounts, sourceAuditStatus), [applications, recommendationCounts, sort, sourceAuditStatus]);
  const sortBy = (key: ApplicationSortKey) => setSort((current) => current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" });

  return (
    <div className="data-table-wrap">
      <table className="data-table application-table">
        <thead>
          <tr>
            <SortableApplicationHeader label="Name" sortKey="name" activeSort={sort} onSort={sortBy} />
            <SortableApplicationHeader label="Primary Worker" sortKey="primaryWorkerName" activeSort={sort} onSort={sortBy} />
            {showSourceAudit ? <SortableApplicationHeader label="Code audit" sortKey="codeAudit" activeSort={sort} onSort={sortBy} /> : null}
            <SortableApplicationHeader label="Recommendations" sortKey="recommendations" activeSort={sort} onSort={sortBy} />
            <SortableApplicationHeader label="High+" sortKey="highOrMore" activeSort={sort} onSort={sortBy} />
            <SortableApplicationHeader label="Resources" sortKey="resources" activeSort={sort} onSort={sortBy} />
            <SortableApplicationHeader label="Confidence" sortKey="confidence" activeSort={sort} onSort={sortBy} />
            <SortableApplicationHeader label="Last Seen" sortKey="lastSeenAt" activeSort={sort} onSort={sortBy} />
          </tr>
        </thead>
        <tbody>
          {sortedApplications.length ? sortedApplications.map((application) => <ApplicationTableRow application={application} accountId={accountId} primary={primary} recommendationCounts={recommendationCounts} sourceAuditStatus={sourceAuditStatus} key={application.id} />) : <tr><td colSpan={showSourceAudit ? 8 : 7}>{emptyText}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function SortableApplicationHeader({ label, sortKey, activeSort, onSort }: { label: string; sortKey: ApplicationSortKey; activeSort: { key: ApplicationSortKey; direction: SortDirection }; onSort: (key: ApplicationSortKey) => void }) {
  const active = activeSort.key === sortKey;
  return <th aria-sort={active ? (activeSort.direction === "asc" ? "ascending" : "descending") : "none"}><button className="table-sort-button" type="button" onClick={() => onSort(sortKey)}>{label}<span aria-hidden="true">{active ? (activeSort.direction === "asc" ? "↑" : "↓") : "↕"}</span></button></th>;
}

function ApplicationTableRow({ application, accountId, primary, recommendationCounts, sourceAuditStatus }: { application: Application; accountId: string; primary: boolean; recommendationCounts: ApplicationRecommendationCounts; sourceAuditStatus?: Record<string, SourceAuditStatus> }) {
  const href = primary ? `/applications/${application.id}` : `/accounts/${accountId}/applications/${application.id}`;
  const counts = recommendationCounts[application.id] ?? { total: 0, highOrMore: 0 };
  const codeAudit = sourceAuditStatus?.[application.id] ?? "missing";
  return (
    <tr>
      <td><Link to={href}>{application.name}</Link></td>
      <td className="truncate-cell"><span>{application.primaryWorkerName}</span></td>
      {sourceAuditStatus ? <td><span className={`source-status ${codeAudit}`}>{sourceAuditLabel(codeAudit)}</span></td> : null}
      <td>{counts.total}</td>
      <td>{counts.highOrMore}</td>
      <td>{application.resources.length}</td>
      <td>{application.discoveryConfidence}</td>
      <td>{formatDate(application.lastSeenAt)}</td>
    </tr>
  );
}

function sourceAuditLabel(status: SourceAuditStatus) {
  if (status === "completed") return "Audited";
  if (status === "failed") return "Failed";
  if (status === "pending") return "Running";
  return "Not provided";
}

export function ApplicationGraph({ application }: { application: Application }) {
  if (!application.graph.nodes.length) return null;
  return (
    <div className="card app-graph">
      <h2>Application graph</h2>
      <div className="graph-nodes">
        {application.graph.nodes.map((node) => <div className={`graph-node ${node.type}`} key={node.id}><strong>{node.label}</strong><span>{displayResourceType(node.type)}</span><small>{node.id}</small></div>)}
      </div>
      <div className="graph-edges">
        {application.graph.edges.map((edge) => <p key={`${edge.from}-${edge.to}-${edge.label}`}><strong>{edge.label}</strong>: <small>{edge.from} {"->"} {edge.to}</small> ({edge.confidence})</p>)}
      </div>
    </div>
  );
}

export function ApplicationSideNav({ application, accountId, primary, active }: { application: Application; accountId: string; primary: boolean; active: "overview" | string }) {
  const resources = dedupeResources(application.resources);
  const d1Resources = resources.filter((resource) => resource.resourceType === "d1");
  return (
    <aside className="application-side-nav">
      <Link className={active === "overview" ? "active" : ""} to={primary ? `/applications/${application.id}` : `/accounts/${accountId}/applications/${application.id}`}>Overview</Link>
      <Link className={active === "source" ? "active" : ""} to={primary ? `/applications/${application.id}/source` : `/accounts/${accountId}/applications/${application.id}/source`}>Source</Link>
      {d1Resources.length ? <div className="side-nav-section-title">DB</div> : null}
      {d1Resources.map((resource) => <Link className={active === resource.resourceId ? "active" : ""} key={resource.id} to={primary ? `/applications/${application.id}/d1/${resource.resourceId}` : `/accounts/${accountId}/applications/${application.id}/d1/${resource.resourceId}`} title={resource.resourceName}>{resource.bindingName ?? resource.resourceName}</Link>)}
      <ProductNavSection title="KV" product="kv" resources={resources.filter((resource) => resource.resourceType === "kv_namespace")} application={application} accountId={accountId} primary={primary} active={active} />
      <ProductNavSection title="AI" product="ai" resources={resources.filter((resource) => resource.resourceType === "ai")} application={application} accountId={accountId} primary={primary} active={active} />
      <ProductNavSection title="Vectorize" product="vectorize" resources={resources.filter((resource) => resource.resourceType === "vectorize")} application={application} accountId={accountId} primary={primary} active={active} />
      <ProductNavSection title="Durable Objects" product="durable-objects" resources={resources.filter((resource) => resource.resourceType === "durable_object")} application={application} accountId={accountId} primary={primary} active={active} />
    </aside>
  );
}

function dedupeResources(resources: Application["resources"]) {
  const byKey = new Map<string, Application["resources"][number]>();
  for (const resource of resources) {
    const key = resource.resourceType === "durable_object" ? durableObjectKey(resource) : `${resource.resourceType}:${resource.resourceId}:${resource.bindingName ?? ""}`;
    if (!byKey.has(key)) byKey.set(key, resource);
  }
  return Array.from(byKey.values());
}

function durableObjectKey(resource: Application["resources"][number]) {
  const metadata = resource.metadata ?? {};
  const namespaceId = typeof metadata.namespace_id === "string" ? metadata.namespace_id : undefined;
  const scriptName = typeof metadata.script_name === "string" ? metadata.script_name : typeof metadata.worker_name === "string" ? metadata.worker_name : undefined;
  const className = typeof metadata.class_name === "string" ? metadata.class_name : resource.resourceName;
  return `durable_object:${namespaceId ?? [scriptName, className].filter(Boolean).join(":") ?? resource.resourceId}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function ProductNavSection({ title, product, resources, application, accountId, primary, active }: { title: string; product: ProductKind; resources: Application["resources"]; application: Application; accountId: string; primary: boolean; active: string }) {
  if (!resources.length) return null;
  return <>{<div className="side-nav-section-title">{title}</div>}{resources.map((resource) => <Link className={active === `${product}:${resource.resourceId}` ? "active" : ""} key={resource.id} to={productResourceHref(resource.resourceType, application.id, resource.resourceId, accountId, primary)!} title={resource.resourceName}>{resource.bindingName ?? resource.resourceName}</Link>)}</>;
}

function sortApplications(applications: Application[], key: ApplicationSortKey, direction: SortDirection, recommendationCounts: ApplicationRecommendationCounts, sourceAuditStatus?: Record<string, SourceAuditStatus>) {
  const multiplier = direction === "asc" ? 1 : -1;
  return [...applications].sort((a, b) => {
    const result = compareApplicationValue(applicationSortValue(a, key, recommendationCounts, sourceAuditStatus), applicationSortValue(b, key, recommendationCounts, sourceAuditStatus));
    return result === 0 ? compareApplicationValue(a.name, b.name) : result * multiplier;
  });
}

function applicationSortValue(application: Application, key: ApplicationSortKey, recommendationCounts: ApplicationRecommendationCounts, sourceAuditStatus?: Record<string, SourceAuditStatus>) {
  const counts = recommendationCounts[application.id] ?? { total: 0, highOrMore: 0 };
  if (key === "codeAudit") return sourceAuditStatus?.[application.id] ?? "missing";
  if (key === "recommendations") return counts.total;
  if (key === "highOrMore") return counts.highOrMore;
  if (key === "resources") return application.resources.length;
  if (key === "confidence") return application.discoveryConfidence;
  if (key === "lastSeenAt") return Date.parse(application.lastSeenAt);
  return application[key];
}

function compareApplicationValue(left: string | number | undefined, right: string | number | undefined) {
  const normalizedLeft = normalizeSortValue(left);
  const normalizedRight = normalizeSortValue(right);
  if (typeof normalizedLeft === "number" && typeof normalizedRight === "number") return normalizedLeft - normalizedRight;
  return String(normalizedLeft).localeCompare(String(normalizedRight), undefined, { numeric: true, sensitivity: "base" });
}

function normalizeSortValue(value: string | number | undefined) {
  if (typeof value === "number") return Number.isNaN(value) ? -Infinity : value;
  return value ?? "";
}
