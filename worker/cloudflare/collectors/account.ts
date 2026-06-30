import type { ApplicationResourceFact, AuditFacts, BestPracticeCheck, BillingInfo, DiscoveredApplication, ErrorAnalytics, LimitCard, UsageGraph, VisibilityFact, WorkerFact, WorkerReferenceFact, ZoneFact } from "../../types";
import { planLimit } from "../../audit/limits-catalog";
import { CloudflareGraphqlClient } from "../graphql-client";
import { CloudflareApiClient } from "../rest-client";
import { collectAIGatewayAnalyses, collectAIAnalyses } from "./ai";
import { collectD1Analyses, enrichD1ResourceNames } from "./d1";
import { collectDurableObjectAnalyses } from "./durable-objects";
import { collectKVAnalyses } from "./kv";
import { collectVectorizeAnalyses } from "./vectorize";

type AccountApi = { id: string; name: string; settings?: { enforce_twofactor?: boolean }; plan?: { name?: string } };
type ZoneApi = { id: string; name: string; status?: string; paused?: boolean; plan?: { name?: string } };
type DnsRecordApi = { id: string; type: string; proxied?: boolean };
type SettingApi = { id: string; value: string | number | boolean };
type DnssecApi = { status?: string };
type WorkerScriptApi = { id?: string; script_name?: string; created_on?: string; modified_on?: string; compatibility_date?: string; usage_model?: string };
type WorkerRouteApi = { id: string; pattern: string; script?: string };
type WorkerBindingApi = {
  name?: string;
  type?: string;
  database_id?: string;
  id?: string;
  namespace_id?: string;
  workflow_name?: string;
  class_name?: string;
  script_name?: string;
  bucket_name?: string;
  queue_name?: string;
  service?: string;
  dataset?: string;
  index_name?: string;
  pipeline?: string;
  namespace?: string;
};
type WorkerSettingsApi = {
  bindings?: WorkerBindingApi[];
  compatibility_date?: string;
  logpush?: boolean;
  observability?: WorkerBetaApi["observability"];
  tags?: string[];
  usage_model?: string;
};
type WorkerVersionApi = WorkerSettingsApi & { id?: string; number?: number; created_on?: string };
type WorkerBetaApi = {
  id: string;
  name: string;
  created_on?: string;
  updated_on?: string;
  deployed_on?: string;
  logpush?: boolean;
  observability?: { enabled?: boolean; logs?: { enabled?: boolean; persist?: boolean; invocation_logs?: boolean }; traces?: { enabled?: boolean; persist?: boolean } };
  references?: {
    domains?: Array<{ id: string; hostname: string; zone_id?: string; zone_name?: string }>;
    durable_objects?: Array<{ namespace_id: string; namespace_name: string; worker_id?: string; worker_name?: string }>;
    queues?: Array<{ queue_consumer_id?: string; queue_id: string; queue_name: string }>;
    workers?: Array<{ id: string; name: string }>;
    dispatch_namespace_outbounds?: Array<{ namespace_id: string; namespace_name: string; worker_id?: string; worker_name?: string }>;
  };
  subdomain?: { enabled?: boolean; previews_enabled?: boolean };
  tags?: string[];
  tail_consumers?: Array<{ name: string }>;
};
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
  const facts: AuditFacts = { applications: [], zones: [], workers: [], usage: [], usageGraphs: [], limitCards: [], d1Databases: [], kvNamespaces: [], aiBindings: [], aiGateways: [], vectorizeIndexes: [], durableObjects: [], bestPractices: [], visibility };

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
    facts.workers.push(...(await collectWorkers(client, accountId, facts.zones.map((zone) => zone.id))));
  } catch (error) {
    visibility.push({ module: "deployment", status: "partial", message: messageFor(error, "Workers inventory could not be fully collected.") });
  }

  facts.applications.push(...buildApplications(accountId, facts.workers));

  try {
    facts.d1Databases.push(...(await collectD1Analyses(client, new CloudflareGraphqlClient(token), accountId, facts.applications)));
    enrichD1ResourceNames(facts.applications, facts.d1Databases);
    if (facts.d1Databases.length) visibility.push({ module: "d1", status: "complete", message: "D1 schema, table, and index information was collected." });
  } catch (error) {
    visibility.push({ module: "d1", status: "partial", message: messageFor(error, "D1 schema analysis could not be completed.") });
  }

  try {
    facts.kvNamespaces.push(...(await collectKVAnalyses(client, accountId, facts.applications)));
    if (facts.kvNamespaces.length) visibility.push({ module: "kv", status: "complete", message: "KV namespace information was collected." });
  } catch (error) {
    visibility.push({ module: "kv", status: "partial", message: messageFor(error, "KV analysis could not be completed.") });
  }

  try {
    facts.aiGateways.push(...(await collectAIGatewayAnalyses(client, accountId)));
    facts.aiBindings.push(...(await collectAIAnalyses(client, accountId, facts.applications, facts.aiGateways)));
    if (facts.aiBindings.length || facts.aiGateways.length) visibility.push({ module: "ai", status: "complete", message: "Workers AI and AI Gateway information was collected." });
  } catch (error) {
    visibility.push({ module: "ai", status: "partial", message: messageFor(error, "AI analysis could not be completed.") });
  }

  try {
    facts.vectorizeIndexes.push(...(await collectVectorizeAnalyses(client, accountId, facts.applications)));
    if (facts.vectorizeIndexes.length) visibility.push({ module: "vectorize", status: "complete", message: "Vectorize index information was collected." });
  } catch (error) {
    visibility.push({ module: "vectorize", status: "partial", message: messageFor(error, "Vectorize analysis could not be completed.") });
  }

  try {
    facts.durableObjects.push(...(await collectDurableObjectAnalyses(new CloudflareGraphqlClient(token), accountId, facts.applications)));
    if (facts.durableObjects.length) visibility.push({ module: "durable_objects", status: facts.durableObjects.some((item) => item.metrics) ? "complete" : "partial", message: "Durable Object bindings and available metrics were collected." });
  } catch (error) {
    visibility.push({ module: "durable_objects", status: "partial", message: messageFor(error, "Durable Objects analysis could not be completed.") });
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

async function collectWorkers(client: CloudflareApiClient, accountId: string, zoneIds: string[]) {
  try {
    const workers = await client.list<WorkerBetaApi>(`/accounts/${accountId}/workers/workers`, { order_by: "updated_on", order: "desc" });
    return Promise.all(workers.map(async (worker) => {
      const bindingReferences = await collectWorkerBindingReferences(client, accountId, worker.id, worker.name);
      return betaWorkerToFact(worker, bindingReferences);
    }));
  } catch {
    const scripts = await client.list<WorkerScriptApi>(`/accounts/${accountId}/workers/scripts`);
    const routes = await collectAllRoutes(client, zoneIds);
    return Promise.all(scripts.map(async (script) => {
      const name = script.id ?? script.script_name ?? "unknown-worker";
      const scriptRoutes = routes.filter((route) => route.script === name);
      const references: WorkerReferenceFact[] = scriptRoutes.map((route) => ({
        type: "route",
        id: route.id,
        name: route.pattern,
        metadata: { pattern: route.pattern, script: route.script },
      }));
      references.push(...(await collectWorkerBindingReferences(client, accountId, name, name)));
      return {
        id: name,
        name,
        compatibilityDate: script.compatibility_date,
        hasObservability: undefined,
        hasLogpush: undefined,
        tags: [],
        domains: [],
        tailConsumers: [],
        references,
        routeCount: scriptRoutes.length,
        broadRouteCount: scriptRoutes.filter((route) => route.pattern.endsWith("/*") || route.pattern === "*").length,
        environmentVariables: 0,
        createdOn: script.created_on,
        updatedOn: script.modified_on,
      } satisfies WorkerFact;
    }));
  }
}

async function collectWorkerBindingReferences(client: CloudflareApiClient, accountId: string, workerId: string, workerName: string) {
  try {
    const settings = (await client.get<WorkerSettingsApi>(`/accounts/${accountId}/workers/scripts/${encodeURIComponent(workerName)}/settings`)).result;
    return bindingsToReferences(settings.bindings ?? [], "workers-script-settings");
  } catch {
    try {
      const version = (await client.get<WorkerVersionApi>(`/accounts/${accountId}/workers/workers/${encodeURIComponent(workerId)}/versions/latest`)).result;
      return bindingsToReferences(version.bindings ?? [], "workers-version-settings");
    } catch {
      return [];
    }
  }
}

function bindingsToReferences(bindings: WorkerBindingApi[], discoveredBy: string): WorkerReferenceFact[] {
  return bindings
    .map((binding) => bindingToReference(binding, discoveredBy))
    .filter((reference): reference is WorkerReferenceFact => Boolean(reference));
}

function bindingToReference(binding: WorkerBindingApi, discoveredBy: string): WorkerReferenceFact | null {
  if (!binding.type || !binding.name) return null;
  const type = normalizeBindingType(binding.type);
  const id = bindingResourceId(binding);
  const name = bindingResourceName(binding, id);
  return {
    type,
    id,
    name: type === "durable_object" ? binding.class_name ?? name : name,
    bindingName: binding.name,
    metadata: { ...binding, discoveredBy },
  };
}

function normalizeBindingType(type: string): WorkerReferenceFact["type"] {
  switch (type) {
    case "ai":
    case "analytics_engine":
    case "browser":
    case "d1":
    case "dispatch_namespace":
    case "hyperdrive":
    case "kv_namespace":
    case "queue":
    case "r2_bucket":
    case "vectorize":
    case "workflow":
      return type;
    case "plain_text":
      return "environment_variable";
    case "secret_text":
      return "secret";
    case "durable_object_namespace":
      return "durable_object";
    case "service":
      return "service_binding";
    default:
      return "unknown_binding";
  }
}

function bindingResourceId(binding: WorkerBindingApi) {
  if (binding.type === "durable_object_namespace") return binding.namespace_id ?? binding.id ?? [binding.script_name, binding.class_name].filter(Boolean).join(":") ?? binding.name ?? "unknown";
  return binding.database_id
    ?? binding.id
    ?? binding.namespace_id
    ?? binding.workflow_name
    ?? binding.bucket_name
    ?? binding.queue_name
    ?? binding.service
    ?? binding.dataset
    ?? binding.index_name
    ?? binding.pipeline
    ?? binding.namespace
    ?? binding.name
    ?? "unknown";
}

function bindingResourceName(binding: WorkerBindingApi, fallback: string) {
  if (binding.type === "durable_object_namespace") return binding.class_name ?? binding.namespace ?? binding.namespace_id ?? fallback;
  return binding.workflow_name
    ?? binding.bucket_name
    ?? binding.queue_name
    ?? binding.service
    ?? binding.dataset
    ?? binding.index_name
    ?? binding.pipeline
    ?? binding.namespace
    ?? binding.database_id
    ?? binding.namespace_id
    ?? fallback;
}

function betaWorkerToFact(worker: WorkerBetaApi, bindingReferences: WorkerReferenceFact[]): WorkerFact {
  const references: WorkerReferenceFact[] = [...bindingReferences];
  for (const domain of worker.references?.domains ?? []) {
    references.push({ type: "domain", id: domain.id, name: domain.hostname, metadata: domain });
  }
  for (const queue of worker.references?.queues ?? []) {
    references.push({ type: "queue", id: queue.queue_id, name: queue.queue_name, bindingName: queue.queue_name, metadata: queue });
  }
  for (const durableObject of worker.references?.durable_objects ?? []) {
    references.push({ type: "durable_object", id: durableObject.namespace_id, name: durableObject.namespace_name, bindingName: durableObject.namespace_name, metadata: durableObject });
  }
  for (const boundWorker of worker.references?.workers ?? []) {
    references.push({ type: "service_binding", id: boundWorker.id, name: boundWorker.name, bindingName: boundWorker.name, metadata: boundWorker });
  }
  for (const namespace of worker.references?.dispatch_namespace_outbounds ?? []) {
    references.push({ type: "dispatch_namespace", id: namespace.namespace_id, name: namespace.namespace_name, bindingName: namespace.namespace_name, metadata: namespace });
  }
  for (const consumer of worker.tail_consumers ?? []) {
    references.push({ type: "tail_consumer", id: consumer.name, name: consumer.name, metadata: consumer });
  }
  return {
    id: worker.id,
    name: worker.name,
    hasObservability: Boolean(worker.observability?.enabled || worker.observability?.logs?.enabled || worker.observability?.traces?.enabled),
    hasLogpush: worker.logpush,
    tags: worker.tags ?? [],
    domains: (worker.references?.domains ?? []).map((domain) => ({ id: domain.id, hostname: domain.hostname, zoneId: domain.zone_id, zoneName: domain.zone_name })),
    tailConsumers: (worker.tail_consumers ?? []).map((consumer) => consumer.name),
    references: dedupeReferences(references),
    routeCount: (worker.references?.domains ?? []).length,
    broadRouteCount: 0,
    environmentVariables: 0,
    createdOn: worker.created_on,
    updatedOn: worker.updated_on,
    deployedOn: worker.deployed_on,
  };
}

function dedupeReferences(references: WorkerReferenceFact[]) {
  const byKey = new Map<string, WorkerReferenceFact>();
  for (const reference of references) {
    const key = canonicalReferenceKey(reference);
    const existing = byKey.get(key);
    byKey.set(key, existing ? mergeReferences(existing, reference) : reference);
  }
  return Array.from(byKey.values());
}

function canonicalReferenceKey(reference: WorkerReferenceFact) {
  if (reference.type !== "durable_object") return `${reference.type}:${reference.id}`;
  const namespaceId = stringMetadata(reference.metadata, "namespace_id");
  if (namespaceId) return `durable_object:${namespaceId}`;
  const scriptName = stringMetadata(reference.metadata, "script_name") ?? stringMetadata(reference.metadata, "worker_name");
  const className = stringMetadata(reference.metadata, "class_name") ?? reference.name;
  return `durable_object:${[scriptName, className].filter(Boolean).join(":") || reference.id}`;
}

function mergeReferences(a: WorkerReferenceFact, b: WorkerReferenceFact): WorkerReferenceFact {
  if (a.type !== "durable_object") return a;
  const namespaceId = stringMetadata(a.metadata, "namespace_id") ?? stringMetadata(b.metadata, "namespace_id");
  const className = stringMetadata(a.metadata, "class_name") ?? stringMetadata(b.metadata, "class_name");
  const namespaceName = stringMetadata(a.metadata, "namespace_name") ?? stringMetadata(b.metadata, "namespace_name");
  return {
    type: "durable_object",
    id: namespaceId ?? a.id ?? b.id,
    name: className ?? namespaceName ?? a.name ?? b.name,
    bindingName: a.bindingName ?? b.bindingName,
    metadata: { ...b.metadata, ...a.metadata, namespace_id: namespaceId, class_name: className, namespace_name: namespaceName },
  };
}

function stringMetadata(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];
  return typeof value === "string" && value ? value : undefined;
}

function buildApplications(accountId: string, workers: WorkerFact[]): DiscoveredApplication[] {
  return workers.map((worker) => {
    const workerNodeId = `worker:${worker.name}`;
    const resources: ApplicationResourceFact[] = dedupeApplicationResources(worker.references.map((reference) => ({
      resourceType: reference.type,
      resourceId: reference.id,
      resourceName: reference.name,
      bindingName: reference.bindingName,
      relationshipConfidence: reference.type === "route" ? "inferred" : "confirmed",
      discoveredBy: reference.type === "route" ? "workers-routes-fallback" : "workers-beta-references",
      metadata: reference.metadata,
    })));
    const nodes = [{ id: workerNodeId, label: worker.name, type: "worker" }];
    const edges = [];
    for (const resource of resources) {
      const resourceNodeId = `${resource.resourceType}:${resource.resourceId}`;
      nodes.push({ id: resourceNodeId, label: resource.resourceName, type: resource.resourceType });
      edges.push({ from: workerNodeId, to: resourceNodeId, label: resource.bindingName ?? resource.resourceType, confidence: resource.relationshipConfidence });
    }
    return {
      name: worker.name,
      cloudflareAccountId: accountId,
      primaryWorkerName: worker.name,
      discoveryConfidence: "confirmed",
      graph: { nodes, edges },
      resources,
      worker,
    };
  });
}

function dedupeApplicationResources(resources: ApplicationResourceFact[]) {
  const byKey = new Map<string, ApplicationResourceFact>();
  for (const resource of resources) {
    const key = canonicalApplicationResourceKey(resource);
    const existing = byKey.get(key);
    byKey.set(key, existing ? mergeApplicationResources(existing, resource) : resource);
  }
  return Array.from(byKey.values());
}

function canonicalApplicationResourceKey(resource: ApplicationResourceFact) {
  if (resource.resourceType !== "durable_object") return `${resource.resourceType}:${resource.resourceId}:${resource.bindingName ?? ""}`;
  const namespaceId = stringMetadata(resource.metadata, "namespace_id");
  if (namespaceId) return `durable_object:${namespaceId}`;
  const scriptName = stringMetadata(resource.metadata, "script_name") ?? stringMetadata(resource.metadata, "worker_name");
  const className = stringMetadata(resource.metadata, "class_name") ?? resource.resourceName;
  return `durable_object:${[scriptName, className].filter(Boolean).join(":") || resource.resourceId}`;
}

function mergeApplicationResources(a: ApplicationResourceFact, b: ApplicationResourceFact): ApplicationResourceFact {
  if (a.resourceType !== "durable_object") return a;
  const namespaceId = stringMetadata(a.metadata, "namespace_id") ?? stringMetadata(b.metadata, "namespace_id");
  const className = stringMetadata(a.metadata, "class_name") ?? stringMetadata(b.metadata, "class_name");
  const namespaceName = stringMetadata(a.metadata, "namespace_name") ?? stringMetadata(b.metadata, "namespace_name");
  return {
    resourceType: "durable_object",
    resourceId: namespaceId ?? a.resourceId,
    resourceName: className ?? namespaceName ?? a.resourceName,
    bindingName: a.bindingName ?? b.bindingName,
    relationshipConfidence: a.relationshipConfidence === "confirmed" || b.relationshipConfidence === "confirmed" ? "confirmed" : a.relationshipConfidence,
    discoveredBy: [a.discoveredBy, b.discoveredBy].filter((value, index, all) => all.indexOf(value) === index).join(","),
    metadata: { ...b.metadata, ...a.metadata, namespace_id: namespaceId, class_name: className, namespace_name: namespaceName },
  };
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
