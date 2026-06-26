import type { AuditFacts, BestPracticeCheck, BillingInfo, ErrorAnalytics, LimitCard, UsageGraph, VisibilityFact, WorkerFact, ZoneFact } from "../../types";
import { planLimit } from "../../audit/limits-catalog";
import { CloudflareGraphqlClient } from "../graphql-client";
import { CloudflareApiClient } from "../rest-client";

type AccountApi = { id: string; name: string; settings?: { enforce_twofactor?: boolean }; plan?: { name?: string } };
type ZoneApi = { id: string; name: string; status?: string; paused?: boolean; plan?: { name?: string } };
type DnsRecordApi = { id: string; type: string; proxied?: boolean };
type SettingApi = { id: string; value: string | number | boolean };
type DnssecApi = { status?: string };
type WorkerScriptApi = { id?: string; script_name?: string; created_on?: string; modified_on?: string; compatibility_date?: string; usage_model?: string };
type WorkerRouteApi = { id: string; pattern: string; script?: string };
type SubscriptionApi = {
  id?: string;
  product?: { name?: string } | string;
  product_name?: string;
  frequency?: string;
  currency?: string;
  price?: number;
  amount?: number;
  status?: string;
};

export async function collectAccountFacts(token: string, accountId: string): Promise<AuditFacts> {
  const client = new CloudflareApiClient(token);
  const visibility: VisibilityFact[] = [];
  const facts: AuditFacts = { zones: [], workers: [], usage: [], usageGraphs: [], limitCards: [], bestPractices: [], visibility };

  try {
    const account = await client.get<AccountApi>(`/accounts/${accountId}`);
    facts.account = { id: account.result.id, name: account.result.name, planName: account.result.plan?.name };
  } catch (error) {
    visibility.push({ module: "account", status: "not_authorized", message: messageFor(error, "Account metadata could not be collected.") });
  }

  try {
    const zones = await client.list<ZoneApi>("/zones", { account_id: accountId });
    for (const zone of zones) {
      const zoneFact: ZoneFact = {
        id: zone.id,
        name: zone.name,
        status: zone.status,
        paused: zone.paused,
        planName: zone.plan?.name,
        proxiedRecords: 0,
        dnsOnlyRecords: 0,
      };
      try {
        const [settings, dnssec, dnsRecords] = await Promise.all([
          collectSettings(client, zone.id),
          collectDnssec(client, zone.id),
          collectDnsRecords(client, zone.id),
        ]);
        zoneFact.sslMode = stringSetting(settings, "ssl");
        zoneFact.minTlsVersion = stringSetting(settings, "min_tls_version");
        zoneFact.alwaysUseHttps = stringSetting(settings, "always_use_https");
        zoneFact.browserCacheTtl = numberSetting(settings, "browser_cache_ttl");
        zoneFact.dnssecStatus = dnssec.status ?? "unknown";
        zoneFact.proxiedRecords = dnsRecords.filter((record) => record.proxied).length;
        zoneFact.dnsOnlyRecords = dnsRecords.filter((record) => ["A", "AAAA", "CNAME"].includes(record.type) && !record.proxied).length;
      } catch (error) {
        visibility.push({ module: "security", status: "partial", message: messageFor(error, `Some zone settings could not be collected for ${zone.name}.`) });
      }
      facts.zones.push(zoneFact);
    }
  } catch (error) {
    visibility.push({ module: "zones", status: "not_authorized", message: messageFor(error, "Zone inventory could not be collected.") });
  }

  try {
    const scripts = await client.list<WorkerScriptApi>(`/accounts/${accountId}/workers/scripts`);
    const routes = await collectAllRoutes(client, facts.zones.map((zone) => zone.id));
    for (const script of scripts) {
      const name = script.id ?? script.script_name ?? "unknown-worker";
      const scriptRoutes = routes.filter((route) => route.script === name);
      facts.workers.push({
        id: name,
        name,
        compatibilityDate: script.compatibility_date,
        routeCount: scriptRoutes.length,
        broadRouteCount: scriptRoutes.filter((route) => route.pattern.endsWith("/*") || route.pattern === "*").length,
        environmentVariables: 0,
      });
    }
  } catch (error) {
    visibility.push({ module: "deployment", status: "partial", message: messageFor(error, "Workers inventory could not be fully collected.") });
  }

  try {
    const analytics = await collectHttpAnalytics(token, facts.zones);
    facts.usageGraphs.push(...analytics.graphs);
    facts.errorAnalytics = analytics.errorAnalytics;
    facts.usage.push(
      { product: "http", resourceId: accountId, metric: "requests_7d", value: analytics.errorAnalytics.totalRequests },
      { product: "http", resourceId: accountId, metric: "errors_7d", value: analytics.errorAnalytics.errorRequests },
      { product: "http", resourceId: accountId, metric: "error_rate", value: analytics.errorAnalytics.errorRate, limit: 0.02 },
    );
    visibility.push({ module: "analytics", status: "complete", message: "HTTP usage and error analytics were collected through the GraphQL Analytics API." });
  } catch (error) {
    facts.errorAnalytics = fallbackErrorAnalytics(messageFor(error, "HTTP analytics and log-derived error rates could not be collected."));
    visibility.push({ module: "analytics", status: "partial", message: facts.errorAnalytics.notes[0] });
  }

  try {
    const auditLogStats = await collectAuditLogStats(client, accountId);
    if (facts.errorAnalytics) {
      facts.errorAnalytics.logErrorEntries += auditLogStats.errorEntries;
      facts.errorAnalytics.notes.push(`Account audit logs contained ${auditLogStats.errorEntries} entries with error/failure-like actions in the last 7 days.`);
    }
    facts.usage.push({ product: "cloudflare-api", resourceId: accountId, metric: "api_audit_log_entries_7d", value: auditLogStats.apiEntries, limit: 1000 });
    facts.usageGraphs.push(...compactGraphs([
      {
        id: "cloudflare-api-activity",
        title: "Cloudflare API activity from audit logs",
        description: "API-originated account audit-log entries in the last 7 days. This is an activity proxy for API usage, not the authoritative global API rate-limit counter.",
        unit: "entries",
        kind: "bar",
        series: [{ label: "API entries", points: auditLogStats.apiEntriesByDay }],
      },
      {
        id: "audit-log-errors",
        title: "Error-like audit log entries",
        description: "Audit-log entries whose action or metadata includes error, failure, denied, blocked, or exception indicators.",
        unit: "entries",
        kind: "bar",
        series: [{ label: "Error-like entries", points: auditLogStats.errorEntriesByDay }],
      },
    ]));
  } catch (error) {
    facts.errorAnalytics?.notes.push(messageFor(error, "Account audit logs could not be checked for error entries."));
  }

  try {
    facts.billing = await collectBillingInfo(client, accountId);
    visibility.push({ module: "billing", status: "complete", message: "Billing subscription information was collected." });
  } catch (error) {
    facts.billing = { source: "unavailable", subscriptions: [], totals: [], notes: [messageFor(error, "Billing subscription information could not be collected.")] };
    visibility.push({ module: "billing", status: "partial", message: facts.billing.notes[0] });
  }

  facts.usageGraphs.push(...buildInventoryGraphs(facts));
  facts.limitCards.push(...buildLimitCards(facts));
  facts.bestPractices.push(...evaluateBestPractices(facts));
  return facts;
}

async function collectBillingInfo(client: CloudflareApiClient, accountId: string): Promise<BillingInfo> {
  const subscriptions = await client.list<SubscriptionApi>(`/accounts/${accountId}/subscriptions`);
  const normalized = subscriptions.map((subscription) => {
    const product = typeof subscription.product === "string" ? subscription.product : subscription.product?.name;
    return {
      id: subscription.id ?? `${product ?? subscription.product_name ?? "subscription"}-${subscription.frequency ?? "unknown"}`,
      product: product ?? subscription.product_name ?? "Unknown product",
      frequency: subscription.frequency,
      currency: subscription.currency,
      amount: subscription.amount ?? subscription.price,
      status: subscription.status,
    };
  });
  const totalsByCurrency = new Map<string, number>();
  for (const item of normalized) {
    if (typeof item.amount !== "number" || !item.currency) continue;
    totalsByCurrency.set(item.currency, (totalsByCurrency.get(item.currency) ?? 0) + item.amount);
  }
  return {
    source: "api",
    subscriptions: normalized,
    totals: Array.from(totalsByCurrency.entries()).map(([currency, amount]) => ({ label: "Subscription total", amount, currency })),
    notes: normalized.length ? [] : ["No billing subscriptions were returned by the Cloudflare API for this account."],
  };
}

function evaluateBestPractices(facts: AuditFacts): BestPracticeCheck[] {
  const sourceUrl = "https://github.com/cloudflare/skills/";
  const checks: BestPracticeCheck[] = [];
  for (const worker of facts.workers) checks.push(...workerBestPractices(worker, sourceUrl));
  for (const zone of facts.zones) checks.push(...zoneBestPractices(zone, sourceUrl));
  if (!facts.workers.length) {
    checks.push({ id: "workers.inventory.none", title: "Workers inventory not detected", category: "workers", status: "not_applicable", resourceName: facts.account?.name ?? "Account", recommendation: "No Workers were discovered or the OAuth token could not see Workers. Workers best-practice checks were skipped.", sourceUrl });
  }
  return checks;
}

function workerBestPractices(worker: WorkerFact, sourceUrl: string): BestPracticeCheck[] {
  const checks: BestPracticeCheck[] = [];
  checks.push({
    id: `workers.compatibility.${worker.id}`,
    title: "Use a recent Workers compatibility date",
    category: "workers",
    status: worker.compatibilityDate && worker.compatibilityDate >= "2025-01-01" ? "passed" : "warning",
    resourceName: worker.name,
    recommendation: "Cloudflare Workers best practices recommend testing and regularly updating compatibility dates to benefit from runtime improvements.",
    sourceUrl,
  });
  checks.push({
    id: `workers.routes.${worker.id}`,
    title: "Avoid overly broad Worker routes",
    category: "performance",
    status: worker.broadRouteCount > 0 ? "warning" : "passed",
    resourceName: worker.name,
    recommendation: "Prefer specific routes and keep static traffic out of compute paths when possible. This reduces unnecessary invocations and improves cache efficiency.",
    sourceUrl,
  });
  checks.push({
    id: `workers.observability.${worker.id}`,
    title: "Enable observability for Worker deployments",
    category: "observability",
    status: worker.hasObservability ? "passed" : "warning",
    resourceName: worker.name,
    recommendation: "Cloudflare skills emphasize observability for production Workers. Enable logs/observability so errors can be diagnosed quickly.",
    sourceUrl,
  });
  return checks;
}

function zoneBestPractices(zone: ZoneFact, sourceUrl: string): BestPracticeCheck[] {
  return [
    {
      id: `security.ssl.${zone.id}`,
      title: "Use strong end-to-end TLS",
      category: "security",
      status: zone.sslMode && ["full", "strict", "full_strict"].includes(zone.sslMode.toLowerCase()) ? "passed" : "warning",
      resourceName: zone.name,
      recommendation: "Prefer Full (strict) SSL/TLS with valid origin certificates for production applications.",
      sourceUrl,
    },
    {
      id: `security.proxy.${zone.id}`,
      title: "Proxy public application DNS records",
      category: "security",
      status: zone.dnsOnlyRecords > zone.proxiedRecords && zone.dnsOnlyRecords > 3 ? "warning" : "passed",
      resourceName: zone.name,
      recommendation: "Proxy public web hostnames through Cloudflare to apply WAF, DDoS protection, caching, and observability.",
      sourceUrl,
    },
  ];
}

async function collectHttpAnalytics(token: string, zones: ZoneFact[]) {
  const graphql = new CloudflareGraphqlClient(token);
  const graphs: UsageGraph[] = [];
  const byHourRequests = new Map<string, number>();
  const byHourErrors = new Map<string, number>();
  const byStatus = new Map<string, number>();
  let totalRequests = 0;
  let errorRequests = 0;

  for (const zone of zones.slice(0, 25)) {
    const groups = await collectZoneHttpAnalyticsInDailyWindows(graphql, zone.id);
    for (const group of groups) {
      const hour = shortHour(group.dimensions.datetimeHour);
      const status = String(group.dimensions.edgeResponseStatus ?? "unknown");
      const requests = numberValue(group.count);
      totalRequests += requests;
      byHourRequests.set(hour, (byHourRequests.get(hour) ?? 0) + requests);
      byStatus.set(status, (byStatus.get(status) ?? 0) + requests);
      if (status.startsWith("5") || status.startsWith("4")) {
        errorRequests += requests;
        byHourErrors.set(hour, (byHourErrors.get(hour) ?? 0) + requests);
      }
    }
  }

  const requestPoints = mapToPoints(byHourRequests);
  const errorPoints = alignPoints(requestPoints, byHourErrors);

  graphs.push(...compactGraphs([
    { id: "http-requests", title: "HTTP requests over time", description: "Total HTTP requests across scanned zones during the last 7 days.", unit: "requests", kind: "line", series: [{ label: "Requests", points: requestPoints }] },
    { id: "http-errors", title: "HTTP error entries over time", description: "4xx and 5xx response entries from HTTP analytics, used as the account-level error log proxy.", unit: "errors", kind: "bar", series: [{ label: "Errors", points: errorPoints }] },
    { id: "status-breakdown", title: "Response status distribution", description: "Requests grouped by edge response status.", unit: "requests", kind: "bar", series: [{ label: "Statuses", points: Array.from(byStatus.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value })) }] },
  ]));

  return {
    graphs,
    errorAnalytics: {
      source: "graphql-http-analytics" as const,
      totalRequests,
      errorRequests,
      errorRate: totalRequests > 0 ? errorRequests / totalRequests : 0,
      logErrorEntries: errorRequests,
      byStatus: Array.from(byStatus.entries()).map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count),
      byHour: Array.from(byHourErrors.entries()).map(([hour, errors]) => ({ hour, errors })),
      notes: ["Cloudflare does not expose a universal traffic log search API for every account. DashDoctor uses GraphQL HTTP analytics group counts as the default error-log signal and augments it with account audit-log checks when available."],
    } satisfies ErrorAnalytics,
  };
}

async function collectZoneHttpAnalyticsInDailyWindows(graphql: CloudflareGraphqlClient, zoneId: string) {
  const groups: HttpAnalyticsGroup[] = [];
  const now = new Date();
  for (let day = 7; day > 0; day -= 1) {
    const start = new Date(now.getTime() - day * 24 * 60 * 60 * 1000);
    const end = new Date(Math.min(start.getTime() + 24 * 60 * 60 * 1000 - 1000, now.getTime()));
    const data = await graphql.query<HttpAnalyticsResponse>(HTTP_ANALYTICS_QUERY, {
      zoneTag: zoneId,
      filter: { datetimeHour_geq: start.toISOString(), datetimeHour_leq: end.toISOString() },
    });
    groups.push(...(data.viewer.zones[0]?.httpRequestsAdaptiveGroups ?? []));
  }
  return groups;
}

async function collectAuditLogStats(client: CloudflareApiClient, accountId: string) {
  const before = new Date().toISOString();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const result = await client.get<Array<{ action?: string; interface?: string; metadata?: unknown; timestamp?: string }>>(`/accounts/${accountId}/logs/audit`, { since, before });
  const apiEntriesByDay = new Map<string, number>();
  const errorEntriesByDay = new Map<string, number>();
  let apiEntries = 0;
  let errorEntries = 0;
  for (const entry of result.result) {
    const day = shortDay(entry.timestamp ?? before);
    if (entry.interface === "api") {
      apiEntries += 1;
      apiEntriesByDay.set(day, (apiEntriesByDay.get(day) ?? 0) + 1);
    }
    if (/error|fail|denied|blocked|exception/i.test(`${entry.action ?? ""} ${JSON.stringify(entry.metadata ?? {})}`)) {
      errorEntries += 1;
      errorEntriesByDay.set(day, (errorEntriesByDay.get(day) ?? 0) + 1);
    }
  }
  return { apiEntries, errorEntries, apiEntriesByDay: mapToPoints(apiEntriesByDay), errorEntriesByDay: mapToPoints(errorEntriesByDay) };
}

function buildInventoryGraphs(facts: AuditFacts): UsageGraph[] {
  const zonePoints = facts.zones.map((zone) => ({ label: zone.name, value: zone.proxiedRecords + zone.dnsOnlyRecords })).sort((a, b) => b.value - a.value).slice(0, 12);
  const dnsOnlyPoints = facts.zones.map((zone) => ({ label: zone.name, value: zone.dnsOnlyRecords })).sort((a, b) => b.value - a.value).slice(0, 12);
  const workerRoutePoints = facts.workers.map((worker) => ({ label: worker.name, value: worker.routeCount })).sort((a, b) => b.value - a.value).slice(0, 12);
  const broadRoutePoints = facts.workers.map((worker) => ({ label: worker.name, value: worker.broadRouteCount })).sort((a, b) => b.value - a.value).slice(0, 12);
  return compactGraphs([
    { id: "dns-records-by-zone", title: "DNS records by zone", description: "Zones with the largest DNS record footprint.", unit: "records", kind: "bar", series: [{ label: "Records", points: zonePoints }] },
    { id: "dns-only-by-zone", title: "DNS-only records by zone", description: "DNS records that bypass the Cloudflare proxy and related protections.", unit: "records", kind: "bar", series: [{ label: "DNS-only", points: dnsOnlyPoints }] },
    { id: "worker-routes", title: "Worker routes by script", description: "Routing footprint for Workers in scanned zones.", unit: "routes", kind: "bar", series: [{ label: "Routes", points: workerRoutePoints }] },
    { id: "broad-worker-routes", title: "Broad Worker routes", description: "Broad route patterns that may increase compute usage unnecessarily.", unit: "routes", kind: "bar", series: [{ label: "Broad routes", points: broadRoutePoints }] },
  ]);
}

function buildLimitCards(facts: AuditFacts): LimitCard[] {
  const planName = facts.account?.planName;
  const docsUrl = "https://developers.cloudflare.com/workers/platform/limits/";
  const maxEnvVars = Math.max(0, ...facts.workers.map((worker) => worker.environmentVariables));
  const totalRoutes = facts.workers.reduce((sum, worker) => sum + worker.routeCount, 0);
  const dnsRecords = facts.zones.reduce((sum, zone) => sum + zone.proxiedRecords + zone.dnsOnlyRecords, 0);
  const apiUsage = facts.usage.find((usage) => usage.product === "cloudflare-api" && usage.metric === "api_audit_log_entries_7d");
  const cards: LimitCard[] = [
    { id: "workers-scripts", label: "Workers scripts", product: "Workers", current: facts.workers.length, limit: planLimit(planName, "scripts"), unit: "scripts", source: "catalog", docsUrl },
    { id: "worker-env-vars", label: "Max env vars on a Worker", product: "Workers", current: maxEnvVars, limit: planLimit(planName, "envVars"), unit: "vars", source: "catalog", docsUrl },
    { id: "worker-routes", label: "Worker routes detected", product: "Workers Routes", current: totalRoutes, limit: 1000, unit: "routes", source: "derived", docsUrl: "https://developers.cloudflare.com/workers/configuration/routing/routes/" },
    { id: "dns-records", label: "DNS records detected", product: "DNS", current: dnsRecords, limit: Math.max(1000, facts.zones.length * 200), unit: "records", source: "derived", docsUrl: "https://developers.cloudflare.com/dns/manage-dns-records/" },
    { id: "cloudflare-api-activity", label: "Cloudflare API audit-log activity", product: "Cloudflare API", current: apiUsage?.value ?? 0, limit: apiUsage?.limit ?? 1000, unit: "entries/7d", source: "derived", docsUrl: "https://developers.cloudflare.com/fundamentals/account/account-security/audit-logs/" },
    { id: "http-error-rate", label: "HTTP error rate", product: "Logs and Analytics", current: Math.round((facts.errorAnalytics?.errorRate ?? 0) * 10000) / 100, limit: 2, unit: "%", source: "derived", docsUrl: "https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/" },
  ];
  return cards.filter((card) => card.current > 0);
}

function compactGraphs(graphs: UsageGraph[]) {
  return graphs.filter((graph) => graph.series.some((series) => series.points.some((point) => point.value > 0)));
}

function fallbackErrorAnalytics(note: string): ErrorAnalytics {
  return { source: "unavailable", totalRequests: 0, errorRequests: 0, errorRate: 0, logErrorEntries: 0, byStatus: [], byHour: [], notes: [note] };
}

const HTTP_ANALYTICS_QUERY = `
query ZoneHttpUsage($zoneTag: string!, $filter: ZoneHttpRequestsAdaptiveGroupsFilter_InputObject) {
  viewer {
    zones(filter: { zoneTag: $zoneTag }) {
      httpRequestsAdaptiveGroups(limit: 10000, filter: $filter, orderBy: [datetimeHour_ASC]) {
        count
        dimensions { datetimeHour edgeResponseStatus }
      }
    }
  }
}`;

type HttpAnalyticsResponse = {
  viewer: {
    zones: Array<{
      httpRequestsAdaptiveGroups: HttpAnalyticsGroup[];
    }>;
  };
};

type HttpAnalyticsGroup = {
  count?: number;
  dimensions: { datetimeHour: string; edgeResponseStatus?: number | string };
};

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function mapToPoints(map: Map<string, number>) {
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value }));
}

function alignPoints(reference: Array<{ label: string; value: number }>, values: Map<string, number>) {
  return reference.map((point) => ({ label: point.label, value: values.get(point.label) ?? 0 }));
}

function shortHour(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} ${date.getUTCHours()}:00`;
}

function shortDay(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

async function collectSettings(client: CloudflareApiClient, zoneId: string) {
  const ids = ["ssl", "min_tls_version", "always_use_https", "browser_cache_ttl"];
  const settings = await Promise.all(ids.map(async (id) => (await client.get<SettingApi>(`/zones/${zoneId}/settings/${id}`)).result));
  return settings;
}

async function collectDnssec(client: CloudflareApiClient, zoneId: string) {
  try {
    return (await client.get<DnssecApi>(`/zones/${zoneId}/dnssec`)).result;
  } catch {
    return { status: "unknown" };
  }
}

async function collectDnsRecords(client: CloudflareApiClient, zoneId: string) {
  return client.list<DnsRecordApi>(`/zones/${zoneId}/dns_records`, { per_page: 100 });
}

async function collectAllRoutes(client: CloudflareApiClient, zoneIds: string[]) {
  const routes: WorkerRouteApi[] = [];
  for (const zoneId of zoneIds) {
    try {
      routes.push(...(await client.list<WorkerRouteApi>(`/zones/${zoneId}/workers/routes`)));
    } catch {
      // Route visibility depends on scopes; rules will record partial module visibility.
    }
  }
  return routes;
}

function stringSetting(settings: SettingApi[], id: string) {
  const value = settings.find((setting) => setting.id === id)?.value;
  return value === undefined ? undefined : String(value);
}

function numberSetting(settings: SettingApi[], id: string) {
  const value = settings.find((setting) => setting.id === id)?.value;
  return typeof value === "number" ? value : undefined;
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error ? `${fallback} ${error.message}` : fallback;
}
