import type { DiscoveredApplication, DurableObjectAnalysis, DurableObjectMetrics, ProductRecommendation } from "../../types";
import { CloudflareGraphqlClient } from "../graphql-client";

export async function collectDurableObjectAnalyses(graphql: CloudflareGraphqlClient, accountId: string, applications: DiscoveredApplication[]) {
  const usage = new Map<string, { names: Set<string>; bindingNames: Set<string>; applicationNames: Set<string>; metadata: Record<string, unknown> }>();
  for (const application of applications) {
    for (const resource of application.resources.filter((item) => item.resourceType === "durable_object")) {
      const item = usage.get(resource.resourceId) ?? { names: new Set<string>(), bindingNames: new Set<string>(), applicationNames: new Set<string>(), metadata: {} };
      item.names.add(resource.resourceName);
      if (resource.bindingName) item.bindingNames.add(resource.bindingName);
      item.applicationNames.add(application.name);
      item.metadata = { ...item.metadata, ...resource.metadata };
      usage.set(resource.resourceId, item);
    }
  }
  let metrics: DurableObjectMetrics | undefined;
  let metricsNote = "Durable Object bindings were collected. Account-level metrics were unavailable.";
  try {
    metrics = await collectDurableObjectMetrics(graphql, accountId);
    metricsNote = "Durable Object metrics are currently shown at account scope for the last 7 days.";
  } catch (error) {
    metricsNote = messageFor(error, "Durable Object GraphQL metrics could not be collected.");
  }

  return Array.from(usage.entries()).map(([id, item]) => {
    const className = typeof item.metadata.class_name === "string" ? item.metadata.class_name : undefined;
    const scriptName = typeof item.metadata.script_name === "string" ? item.metadata.script_name : undefined;
    const analysis: DurableObjectAnalysis = {
      id,
      name: className ?? Array.from(item.names).find((name) => name !== id) ?? Array.from(item.names)[0] ?? id,
      bindingNames: Array.from(item.bindingNames),
      applicationNames: Array.from(item.applicationNames),
      className,
      scriptName,
      metrics,
      storageLimitBytes: 10 * 1024 * 1024 * 1024,
      recommendations: [],
      visibility: metrics ? "complete" : "partial",
      notes: [metricsNote],
    };
    analysis.recommendations = buildDurableObjectRecommendations(analysis);
    return analysis;
  });
}

async function collectDurableObjectMetrics(graphql: CloudflareGraphqlClient, accountId: string): Promise<DurableObjectMetrics> {
  const start = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const data = await graphql.query<DurableObjectMetricsResponse>(DURABLE_OBJECTS_METRICS_QUERY, { accountTag: accountId, start });
  const account = data.viewer.accounts[0];
  const requests = sumGroups(account?.durableObjectsInvocationsAdaptiveGroups, "requests");
  const responseBodySizeBytes = sumGroups(account?.durableObjectsInvocationsAdaptiveGroups, "responseBodySize");
  const cpuTimeMs = sumGroups(account?.durableObjectsPeriodicGroups, "cpuTime");
  const storedBytes = maxGroups(account?.durableObjectsStorageGroups, "storedBytes");
  return { scope: "account", requests, cpuTimeMs, responseBodySizeBytes, storedBytes };
}

function buildDurableObjectRecommendations(analysis: DurableObjectAnalysis): ProductRecommendation[] {
  const recommendations: ProductRecommendation[] = [];
  if (!analysis.metrics) recommendations.push({ id: `${analysis.id}.observability`, severity: "low", title: "Enable Durable Object observability", description: "Durable Object logs and GraphQL metrics are important for detecting hot objects, storage growth, and reset patterns.", evidence: { namespace: analysis.name, applications: analysis.applicationNames }, recommendation: "Enable Worker observability and review Durable Object metrics for invocations, storage, subrequests, and errors." });
  if (typeof analysis.metrics?.storedBytes === "number" && analysis.metrics.storedBytes / analysis.storageLimitBytes >= 0.8) {
    recommendations.push({ id: `${analysis.id}.storage`, severity: "high", title: "Durable Object storage is approaching limit", description: "SQLite-backed Durable Objects have a 10 GiB storage limit per object.", evidence: { storedBytes: analysis.metrics.storedBytes, storageLimitBytes: analysis.storageLimitBytes }, recommendation: "Archive or delete old object state, or shard state across Durable Object instances before writes fail." });
  }
  if (analysis.applicationNames.length > 1) {
    recommendations.push({ id: `${analysis.id}.shared`, severity: "medium", title: "Durable Object namespace is shared by multiple applications", description: "Shared Durable Object namespaces can become a coupling point and create hot-object risk.", evidence: { applications: analysis.applicationNames }, recommendation: "Confirm this namespace is intentionally shared and monitor object-level traffic patterns." });
  }
  return recommendations;
}

const DURABLE_OBJECTS_METRICS_QUERY = `
query DurableObjectAuditMetrics($accountTag: string!, $start: Date!) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      durableObjectsInvocationsAdaptiveGroups(filter: { date_gt: $start }, limit: 1000) { sum { requests responseBodySize } }
      durableObjectsPeriodicGroups(filter: { date_gt: $start }, limit: 1000) { sum { cpuTime } }
      durableObjectsStorageGroups(filter: { date_gt: $start }, limit: 1000) { max { storedBytes } }
      durableObjectsSubrequestsAdaptiveGroups(filter: { date_gt: $start }, limit: 1000) { sum { requestBodySizeUncached } }
    }
  }
}`;

type DurableObjectMetricsResponse = {
  viewer: {
    accounts: Array<{
      durableObjectsInvocationsAdaptiveGroups?: Array<{ sum?: Record<string, number> }>;
      durableObjectsPeriodicGroups?: Array<{ sum?: Record<string, number> }>;
      durableObjectsStorageGroups?: Array<{ max?: Record<string, number> }>;
      durableObjectsSubrequestsAdaptiveGroups?: Array<{ sum?: Record<string, number> }>;
    }>;
  };
};

function sumGroups(groups: Array<{ sum?: Record<string, number> }> | undefined, field: string) {
  return (groups ?? []).reduce((total, group) => total + (group.sum?.[field] ?? 0), 0);
}

function maxGroups(groups: Array<{ max?: Record<string, number> }> | undefined, field: string) {
  const values = (groups ?? []).map((group) => group.max?.[field]).filter((value): value is number => typeof value === "number");
  return values.length ? Math.max(...values) : undefined;
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error ? `${fallback} ${error.message}` : fallback;
}
