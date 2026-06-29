import type { AIAnalysis, DiscoveredApplication, ProductRecommendation } from "../../types";
import { CloudflareApiClient } from "../rest-client";

export async function collectAIAnalyses(client: CloudflareApiClient, accountId: string, applications: DiscoveredApplication[]) {
  const aiApps = applications.filter((application) => application.resources.some((resource) => resource.resourceType === "ai"));
  if (!aiApps.length) return [];
  const notes: string[] = [];
  let gatewayCount: number | undefined;
  try {
    const gateways = await client.list<unknown>(`/accounts/${accountId}/ai-gateway/gateways`);
    gatewayCount = gateways.length;
  } catch (error) {
    notes.push(messageFor(error, "AI Gateway metadata could not be collected."));
  }
  const bindingNames = new Set<string>();
  for (const application of aiApps) for (const resource of application.resources.filter((item) => item.resourceType === "ai")) if (resource.bindingName) bindingNames.add(resource.bindingName);
  const analysis: AIAnalysis = { id: "workers-ai", name: "Workers AI", bindingNames: Array.from(bindingNames), applicationNames: aiApps.map((app) => app.name), gatewayCount, recommendations: [], visibility: notes.length ? "partial" : "complete", notes };
  analysis.recommendations = buildAIRecommendations(analysis);
  return [analysis];
}

function buildAIRecommendations(analysis: AIAnalysis): ProductRecommendation[] {
  const recommendations: ProductRecommendation[] = [];
  if (!analysis.gatewayCount) {
    recommendations.push({ id: "ai.gateway", severity: "medium", title: "Route AI calls through AI Gateway", description: "AI Gateway provides analytics, logging, caching, rate limiting, and spend controls for Workers AI and third-party models.", evidence: { gatewayCount: analysis.gatewayCount ?? 0, applications: analysis.applicationNames }, recommendation: "Use AI Gateway for production AI traffic and configure logging, caching, rate limits, and spend limits." });
  }
  if (analysis.applicationNames.length > 0) {
    recommendations.push({ id: "ai.spend_limits", severity: "low", title: "Configure AI spend limits", description: "AI Gateway supports spend limits to prevent unexpected model costs.", evidence: { applications: analysis.applicationNames }, recommendation: "Add gateway spend limits by model, provider, user, or application metadata where supported." });
  }
  return recommendations;
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error ? `${fallback} ${error.message}` : fallback;
}
