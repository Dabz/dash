import { Link } from "react-router";
import type { Application } from "../types";
import { displayResourceType } from "../utils/display";
import { type ProductKind, productResourceHref } from "../utils/productRoutes";

export function ApplicationCard({ application, accountId, primary }: { application: Application; accountId: string; primary: boolean }) {
  const href = primary ? `/applications/${application.id}` : `/accounts/${accountId}/applications/${application.id}`;
  return <Link className="card application-card" to={href}><span>{application.discoveryConfidence}</span><strong>{application.name}</strong><p>{application.resources.length} resources · {application.graph.edges.length} relationships</p></Link>;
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

function ProductNavSection({ title, product, resources, application, accountId, primary, active }: { title: string; product: ProductKind; resources: Application["resources"]; application: Application; accountId: string; primary: boolean; active: string }) {
  if (!resources.length) return null;
  return <>{<div className="side-nav-section-title">{title}</div>}{resources.map((resource) => <Link className={active === `${product}:${resource.resourceId}` ? "active" : ""} key={resource.id} to={productResourceHref(resource.resourceType, application.id, resource.resourceId, accountId, primary)!} title={resource.resourceName}>{resource.bindingName ?? resource.resourceName}</Link>)}</>;
}
