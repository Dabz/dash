import type { DiscoveredApplication, KVNamespaceAnalysis, ProductRecommendation } from "../../types";
import { CloudflareApiClient } from "../rest-client";

type KVKey = { name: string; expiration?: number; metadata?: unknown };
type KVKeysResponse = KVKey[] | { keys?: KVKey[]; list_complete?: boolean };

export async function collectKVAnalyses(client: CloudflareApiClient, accountId: string, applications: DiscoveredApplication[]) {
  const usage = collectResourceUsage(applications, "kv_namespace");
  const analyses: KVNamespaceAnalysis[] = [];
  for (const [namespaceId, item] of usage) {
    analyses.push(await collectKVAnalysis(client, accountId, namespaceId, Array.from(item.names)[0] ?? namespaceId, Array.from(item.bindingNames), Array.from(item.applicationNames)));
  }
  return analyses;
}

async function collectKVAnalysis(client: CloudflareApiClient, accountId: string, namespaceId: string, name: string, bindingNames: string[], applicationNames: string[]): Promise<KVNamespaceAnalysis> {
  const notes: string[] = [];
  let sampledKeys: Array<{ name: string; expiration?: number; hasMetadata: boolean }> = [];
  let keyCount: number | undefined;
  try {
    const keysResponse = (await client.get<KVKeysResponse>(`/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/keys`, { limit: 100 })).result;
    const keys = Array.isArray(keysResponse) ? keysResponse : keysResponse.keys ?? [];
    sampledKeys = keys.map((key) => ({ name: key.name, expiration: key.expiration, hasMetadata: key.metadata !== undefined && key.metadata !== null }));
    keyCount = sampledKeys.length;
    if (!Array.isArray(keysResponse) && keysResponse.list_complete === false) notes.push("KV namespace has more than 100 keys; key count is sampled and not exact.");
  } catch (error) {
    notes.push(messageFor(error, "KV key sampling could not be collected."));
  }
  const recommendations = buildKVRecommendations({ namespaceId, name, bindingNames, applicationNames, keyCount, sampledKeys });
  return { id: namespaceId, name, bindingNames, applicationNames, keyCount, sampledKeys, recommendations, visibility: notes.length ? "partial" : "complete", notes };
}

function buildKVRecommendations(input: Pick<KVNamespaceAnalysis, "name" | "bindingNames" | "applicationNames" | "keyCount" | "sampledKeys"> & { namespaceId: string }): ProductRecommendation[] {
  const recommendations: ProductRecommendation[] = [];
  if (input.sampledKeys.length > 0 && input.sampledKeys.every((key) => key.expiration === undefined)) {
    recommendations.push({ id: `${input.namespaceId}.ttl`, severity: "low", title: "KV keys may not use TTLs", description: "Sampled keys do not expose expirations. Cache-like KV data without TTL can grow indefinitely.", evidence: { sampledKeys: input.sampledKeys.slice(0, 10).map((key) => key.name) }, recommendation: "Use expiration or expirationTtl for cache-like data and reserve no-TTL keys for durable configuration." });
  }
  if (input.sampledKeys.some((key) => !key.hasMetadata)) {
    recommendations.push({ id: `${input.namespaceId}.metadata`, severity: "info", title: "Consider KV metadata for list-heavy access", description: "Some sampled keys have no metadata. Metadata can avoid list-then-get patterns for small values.", evidence: { sampledWithoutMetadata: input.sampledKeys.filter((key) => !key.hasMetadata).slice(0, 10).map((key) => key.name) }, recommendation: "For list-heavy workflows with small values, store compact data in KV metadata to reduce follow-up reads." });
  }
  if (input.applicationNames.length > 1) {
    recommendations.push({ id: `${input.namespaceId}.shared`, severity: "medium", title: "KV namespace is shared by multiple applications", description: "Shared KV namespaces can couple deployments and environments unexpectedly.", evidence: { applications: input.applicationNames }, recommendation: "Confirm this namespace is intentionally shared. Otherwise split data by application or environment." });
  }
  return recommendations;
}

function collectResourceUsage(applications: DiscoveredApplication[], resourceType: string) {
  const map = new Map<string, { names: Set<string>; bindingNames: Set<string>; applicationNames: Set<string> }>();
  for (const application of applications) {
    for (const resource of application.resources.filter((item) => item.resourceType === resourceType)) {
      const item = map.get(resource.resourceId) ?? { names: new Set<string>(), bindingNames: new Set<string>(), applicationNames: new Set<string>() };
      item.names.add(resource.resourceName);
      if (resource.bindingName) item.bindingNames.add(resource.bindingName);
      item.applicationNames.add(application.name);
      map.set(resource.resourceId, item);
    }
  }
  return map;
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error ? `${fallback} ${error.message}` : fallback;
}
