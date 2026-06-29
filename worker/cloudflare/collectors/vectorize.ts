import type { DiscoveredApplication, ProductRecommendation, VectorizeAnalysis } from "../../types";
import { CloudflareApiClient } from "../rest-client";

type VectorizeIndex = { name?: string; dimensions?: number; metric?: string; vector_count?: number; vectors_count?: number; count?: number };

export async function collectVectorizeAnalyses(client: CloudflareApiClient, accountId: string, applications: DiscoveredApplication[]) {
  const usage = collectResourceUsage(applications, "vectorize");
  const analyses: VectorizeAnalysis[] = [];
  for (const [indexName, item] of usage) {
    analyses.push(await collectVectorizeAnalysis(client, accountId, indexName, Array.from(item.bindingNames), Array.from(item.applicationNames)));
  }
  return analyses;
}

async function collectVectorizeAnalysis(client: CloudflareApiClient, accountId: string, indexName: string, bindingNames: string[], applicationNames: string[]): Promise<VectorizeAnalysis> {
  const vectorLimit = 10_000_000;
  const notes: string[] = [];
  let metadata: VectorizeIndex | undefined;
  try {
    metadata = (await client.get<VectorizeIndex>(`/accounts/${accountId}/vectorize/v2/indexes/${encodeURIComponent(indexName)}`)).result;
  } catch (error) {
    notes.push(messageFor(error, "Vectorize index metadata could not be collected."));
  }
  const vectorCount = metadata?.vector_count ?? metadata?.vectors_count ?? metadata?.count;
  const analysis: VectorizeAnalysis = { id: indexName, name: metadata?.name ?? indexName, bindingNames, applicationNames, dimensions: metadata?.dimensions, metric: metadata?.metric, vectorCount, vectorLimit, recommendations: [], visibility: notes.length ? "partial" : "complete", notes };
  analysis.recommendations = buildVectorizeRecommendations(analysis);
  return analysis;
}

function buildVectorizeRecommendations(index: VectorizeAnalysis): ProductRecommendation[] {
  const recommendations: ProductRecommendation[] = [];
  if (typeof index.vectorCount === "number" && index.vectorCount / index.vectorLimit >= 0.8) {
    recommendations.push({ id: `${index.id}.capacity`, severity: "medium", title: "Vectorize index is approaching vector capacity", description: "Vectorize indexes support up to 10 million vectors per current platform limits.", evidence: { vectorCount: index.vectorCount, vectorLimit: index.vectorLimit }, recommendation: "Plan sharding or cleanup before reaching the index vector limit." });
  }
  if (!index.dimensions) {
    recommendations.push({ id: `${index.id}.dimensions_unknown`, severity: "info", title: "Vector dimensions unavailable", description: "DashDoctor could not confirm the index dimension count.", evidence: { index: index.name }, recommendation: "Verify the index dimensions match the embedding model used by the application." });
  }
  if (index.applicationNames.length > 1) {
    recommendations.push({ id: `${index.id}.shared`, severity: "low", title: "Vectorize index is shared by multiple applications", description: "Shared vector indexes can mix embeddings from different product domains.", evidence: { applications: index.applicationNames }, recommendation: "Confirm sharing is intentional or split indexes by application/domain." });
  }
  return recommendations;
}

function collectResourceUsage(applications: DiscoveredApplication[], resourceType: string) {
  const map = new Map<string, { bindingNames: Set<string>; applicationNames: Set<string> }>();
  for (const application of applications) {
    for (const resource of application.resources.filter((item) => item.resourceType === resourceType)) {
      const item = map.get(resource.resourceId) ?? { bindingNames: new Set<string>(), applicationNames: new Set<string>() };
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
