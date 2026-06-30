import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { listProductInstances } from "../../lib/api";
import type { AIGatewayProductInstance, ProductInstance } from "../../types";
import { formatNumber } from "../../utils/display";

type ProductListKind = "ai-gateway" | "d1" | "kv";

export function PrimaryProductListPage({ product }: { product: ProductListKind }) {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title={`Loading ${productLabel(product)}`} />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <ProductListForAccount accountId={primary.account.accountId} product={product} primary />;
}

export function ProductListPage({ product }: { product: ProductListKind }) {
  const { accountId = "" } = useParams();
  return <ProductListForAccount accountId={accountId} product={product} />;
}

function ProductListForAccount({ accountId, product, primary = false }: { accountId: string; product: ProductListKind; primary?: boolean }) {
  const [instances, setInstances] = useState<Array<AIGatewayProductInstance | ProductInstance>>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { listProductInstances(accountId, product).then((data) => setInstances(data.instances)).finally(() => setLoading(false)); }, [accountId, product]);
  if (loading) return <StatusCard title={`Loading ${productLabel(product)}`} />;
  if (product === "ai-gateway") return <AIGatewayList instances={instances as AIGatewayProductInstance[]} accountId={accountId} primary={primary} />;
  if (product === "d1") return <D1DatabaseList instances={instances as ProductInstance[]} accountId={accountId} primary={primary} />;
  if (product === "kv") return <KVNamespaceList instances={instances as ProductInstance[]} accountId={accountId} primary={primary} />;
  return null;
}

function AIGatewayList({ instances, accountId, primary }: { instances: AIGatewayProductInstance[]; accountId: string; primary: boolean }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return instances;
    return instances.filter((instance) => [instance.resourceName, instance.resourceId].some((value) => value.toLowerCase().includes(normalized)));
  }, [instances, query]);

  return (
    <section>
      <div className="section-heading product-heading">
        <h1>AI Gateway</h1>
        <p>Review gateways, logging, caching, rate limits, and spend controls for AI traffic.</p>
      </div>

      <div className="table-toolbar">
        <label className="table-search">
          <span aria-hidden="true">⌕</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search AI Gateways" />
        </label>
      </div>

      {!instances.length ? <EmptyState title="No AI Gateway found" cta="Run audit" href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <AIGatewayTable instances={filtered} accountId={accountId} primary={primary} total={instances.length} />}
    </section>
  );
}

function AIGatewayTable({ instances, accountId, primary, total }: { instances: AIGatewayProductInstance[]; accountId: string; primary: boolean; total: number }) {
  return (
    <>
      <div className="data-table-wrap">
        <table className="data-table ai-gateway-table">
          <thead>
            <tr><th>Name</th><th>Gateway ID</th><th>Logging</th><th>Caching</th><th>Rate Limits</th><th>Spend Limits</th><th>Updated At</th></tr>
          </thead>
          <tbody>
            {instances.length ? instances.map((instance) => <AIGatewayRow instance={instance} accountId={accountId} primary={primary} key={instance.id} />) : <tr><td colSpan={7}>No AI Gateways match your search.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="table-footer"><p>Showing {instances.length ? 1 : 0} - {instances.length} of {total}</p><div className="pagination" aria-label="Pagination"><button disabled>≪</button><button disabled>‹</button><button className="active" disabled>1</button><button disabled>›</button><button disabled>≫</button></div></div>
    </>
  );
}

function AIGatewayRow({ instance, accountId, primary }: { instance: AIGatewayProductInstance; accountId: string; primary: boolean }) {
  const href = instance.applicationId ? primary ? `/applications/${instance.applicationId}/ai-gateway/${instance.resourceId}` : `/accounts/${accountId}/applications/${instance.applicationId}/ai-gateway/${instance.resourceId}` : null;
  return <tr><td>{href ? <Link to={href}>{instance.resourceName}</Link> : instance.resourceName}</td><td className="truncate-cell"><span>{instance.resourceId}</span></td><td>{formatSetting(metadataBoolean(instance.metadata, "loggingEnabled"))}</td><td>{formatSetting(metadataBoolean(instance.metadata, "cachingEnabled"))}</td><td>{formatSetting(metadataBoolean(instance.metadata, "rateLimitingEnabled"))}</td><td>{formatSetting(metadataBoolean(instance.metadata, "spendLimitsEnabled"))}</td><td>{formatDate(instance.lastSeenAt)}</td></tr>;
}

function KVNamespaceList({ instances, accountId, primary }: { instances: ProductInstance[]; accountId: string; primary: boolean }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return instances;
    return instances.filter((instance) => [instance.resourceName, instance.resourceId, instance.applicationName, instance.bindingName].some((value) => value?.toLowerCase().includes(normalized)));
  }, [instances, query]);

  return (
    <section>
      <div className="section-heading product-heading">
        <h1>Workers KV</h1>
        <p>Store read-heavy application data with globally available KV namespaces.</p>
      </div>

      <div className="table-toolbar">
        <label className="table-search">
          <span aria-hidden="true">⌕</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search KV namespaces" />
        </label>
      </div>

      {!instances.length ? <EmptyState title="No Workers KV found" cta="Run audit" href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <KVNamespaceTable instances={filtered} accountId={accountId} primary={primary} total={instances.length} />}
    </section>
  );
}

function KVNamespaceTable({ instances, accountId, primary, total }: { instances: ProductInstance[]; accountId: string; primary: boolean; total: number }) {
  return (
    <>
      <div className="data-table-wrap">
        <table className="data-table kv-namespace-table">
          <thead>
            <tr><th>Name</th><th>Namespace ID</th><th>Binding</th><th>Application</th><th>Created At</th></tr>
          </thead>
          <tbody>
            {instances.length ? instances.map((instance) => <KVNamespaceRow instance={instance} accountId={accountId} primary={primary} key={instance.id} />) : <tr><td colSpan={5}>No KV namespaces match your search.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="table-footer">
        <p>Showing {instances.length ? 1 : 0} - {instances.length} of {total}</p>
        <div className="pagination" aria-label="Pagination"><button disabled>≪</button><button disabled>‹</button><button className="active" disabled>1</button><button disabled>›</button><button disabled>≫</button></div>
      </div>
    </>
  );
}

function KVNamespaceRow({ instance, accountId, primary }: { instance: ProductInstance; accountId: string; primary: boolean }) {
  const href = primary
    ? `/applications/${instance.applicationId}/kv/${instance.resourceId}`
    : `/accounts/${accountId}/applications/${instance.applicationId}/kv/${instance.resourceId}`;
  return (
    <tr>
      <td><Link to={href}>{instance.resourceName}</Link></td>
      <td className="truncate-cell"><span>{instance.resourceId}</span></td>
      <td>{instance.bindingName ?? "--"}</td>
      <td>{instance.applicationName}</td>
      <td>{formatDate(instance.firstSeenAt)}</td>
    </tr>
  );
}

function D1DatabaseList({ instances, accountId, primary }: { instances: ProductInstance[]; accountId: string; primary: boolean }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return instances;
    return instances.filter((instance) => [instance.resourceName, instance.resourceId, instance.applicationName, instance.bindingName].some((value) => value?.toLowerCase().includes(normalized)));
  }, [instances, query]);

  return (
    <section>
      <div className="section-heading product-heading">
        <div className="heading-title-row"><span className="d1-heading-icon" aria-hidden="true" /><h1>D1 Database</h1></div>
        <p>Create serverless SQLite databases to query relational data.</p>
      </div>

      <div className="table-toolbar">
        <label className="table-search">
          <span aria-hidden="true">⌕</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search databases" />
        </label>
      </div>

      {!instances.length ? <EmptyState title="No D1 Database found" cta="Run audit" href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <D1DatabaseTable instances={filtered} accountId={accountId} primary={primary} total={instances.length} />}
    </section>
  );
}

function D1DatabaseTable({ instances, accountId, primary, total }: { instances: ProductInstance[]; accountId: string; primary: boolean; total: number }) {
  return (
    <>
      <div className="data-table-wrap">
        <table className="data-table d1-database-table">
          <thead>
            <tr><th>Name</th><th>UUID</th><th>Tables</th><th>Queries</th><th>Size</th><th>Created At</th></tr>
          </thead>
          <tbody>
            {instances.length ? instances.map((instance) => <D1DatabaseRow instance={instance} accountId={accountId} primary={primary} key={instance.id} />) : <tr><td colSpan={6}>No databases match your search.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="table-footer">
        <p>Showing {instances.length ? 1 : 0} - {instances.length} of {total}</p>
        <div className="pagination" aria-label="Pagination"><button disabled>≪</button><button disabled>‹</button><button className="active" disabled>1</button><button disabled>›</button><button disabled>≫</button></div>
      </div>
    </>
  );
}

function D1DatabaseRow({ instance, accountId, primary }: { instance: ProductInstance; accountId: string; primary: boolean }) {
  const href = primary
    ? `/applications/${instance.applicationId}/d1/${instance.resourceId}`
    : `/accounts/${accountId}/applications/${instance.applicationId}/d1/${instance.resourceId}`;
  return (
    <tr>
      <td><Link to={href}>{instance.resourceName}</Link></td>
      <td className="truncate-cell"><span>{instance.resourceId}</span></td>
      <td>{formatOptionalNumber(metadataNumber(instance.metadata, ["tables", "tableCount", "table_count"]))}</td>
      <td>{formatOptionalNumber(metadataNumber(instance.metadata, ["queries", "queryCount", "query_count", "readQueries", "writeQueries"]))}</td>
      <td>{formatBytes(metadataNumber(instance.metadata, ["sizeBytes", "size_bytes", "file_size", "storage_bytes"]))}</td>
      <td>{formatDate(instance.firstSeenAt)}</td>
    </tr>
  );
}

function productLabel(product: ProductListKind) {
  if (product === "ai-gateway") return "AI Gateway";
  return product === "d1" ? "D1 Database" : "Workers KV";
}

function metadataBoolean(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];
  return typeof value === "boolean" ? value : undefined;
}

function formatSetting(value?: boolean) {
  if (value === undefined) return "--";
  return value ? "On" : "Off";
}

function metadataNumber(metadata: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function formatOptionalNumber(value?: number) {
  return value === undefined ? "--" : formatNumber(value);
}

function formatBytes(value?: number) {
  if (value === undefined) return "--";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 2 : 1)} kB`;
  return `${(value / 1024 / 1024).toFixed(value < 10 * 1024 * 1024 ? 2 : 1)} MB`;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}
