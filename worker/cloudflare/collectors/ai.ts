import type { AIGatewayAnalysis, AIAnalysis, DiscoveredApplication, ProductRecommendation } from "../../types";
import { CloudflareApiClient } from "../rest-client";

type AIGatewayApi = Record<string, unknown> & {
  id?: string;
  name?: string;
  slug?: string;
  created_at?: string;
  created_on?: string;
  modified_at?: string;
  modified_on?: string;
  updated_at?: string;
};

export async function collectAIGatewayAnalyses(client: CloudflareApiClient, accountId: string): Promise<AIGatewayAnalysis[]> {
  const gateways = await client.list<AIGatewayApi>(`/accounts/${accountId}/ai-gateway/gateways`);
  return gateways.map((gateway) => {
    const id = stringMetadata(gateway, ["id", "slug", "name"]) ?? "unknown-ai-gateway";
    const name = stringMetadata(gateway, ["name", "slug", "id"]) ?? id;
    const analysis: AIGatewayAnalysis = {
      id,
      name,
      slug: stringMetadata(gateway, ["slug"]),
      createdAt: stringMetadata(gateway, ["created_at", "created_on"]),
      updatedAt: stringMetadata(gateway, ["updated_at", "modified_at", "modified_on"]),
      loggingEnabled: booleanMetadata(gateway, ["logging", "logpush", "logs", "logging_enabled", "logpush_enabled"]),
      cachingEnabled: booleanMetadata(gateway, ["caching", "cache", "cache_enabled", "caching_enabled"]),
      rateLimitingEnabled: booleanMetadata(gateway, ["rate_limiting", "rateLimits", "rate_limits", "rate_limiting_enabled"]),
      spendLimitsEnabled: booleanMetadata(gateway, ["spend_limits", "spendLimits", "budgets", "budget", "spend_limits_enabled"]),
      unifiedBillingEnabled: booleanMetadata(gateway, ["unified_billing", "unifiedBilling", "unified_billing_enabled"]),
      metadata: gateway,
      recommendations: [],
      visibility: "complete",
      notes: [],
    };
    analysis.recommendations = buildAIGatewayRecommendations(analysis);
    return analysis;
  });
}

export async function collectAIAnalyses(_client: CloudflareApiClient, _accountId: string, applications: DiscoveredApplication[], gateways: AIGatewayAnalysis[]) {
  const aiApps = applications.filter((application) => application.resources.some((resource) => resource.resourceType === "ai"));
  if (!aiApps.length) return [];
  const bindingNames = new Set<string>();
  for (const application of aiApps) for (const resource of application.resources.filter((item) => item.resourceType === "ai")) if (resource.bindingName) bindingNames.add(resource.bindingName);
  const analysis: AIAnalysis = { id: "workers-ai", name: "Workers AI", bindingNames: Array.from(bindingNames), applicationNames: aiApps.map((app) => app.name), gatewayCount: gateways.length, gateways, recommendations: [], visibility: "complete", notes: [] };
  analysis.recommendations = buildAIRecommendations(analysis);
  return [analysis];
}

function buildAIRecommendations(analysis: AIAnalysis): ProductRecommendation[] {
  const recommendations: ProductRecommendation[] = [];
  if (!analysis.gatewayCount) {
    recommendations.push({ id: "ai.gateway", severity: "medium", title: "Route AI calls through AI Gateway", description: "AI Gateway provides analytics, logging, caching, rate limiting, and spend controls for Workers AI and third-party models.", evidence: { gatewayCount: analysis.gatewayCount ?? 0, applications: analysis.applicationNames }, recommendation: "Use AI Gateway for production AI traffic and configure logging, caching, rate limits, and spend limits." });
  }
  if (analysis.applicationNames.length > 0 && !analysis.gateways.some((gateway) => gateway.spendLimitsEnabled)) {
    recommendations.push({ id: "ai.spend_limits", severity: "low", title: "Configure AI spend limits", description: "AI Gateway supports spend limits to prevent unexpected model costs.", evidence: { applications: analysis.applicationNames, gatewayCount: analysis.gatewayCount ?? 0 }, recommendation: "Add gateway spend limits by model, provider, user, or application metadata where supported." });
  }
  return recommendations;
}

function buildAIGatewayRecommendations(gateway: AIGatewayAnalysis): ProductRecommendation[] {
  const recommendations: ProductRecommendation[] = [];
  if (gateway.loggingEnabled !== true) recommendations.push({ id: `${gateway.id}.logging`, severity: "medium", title: "Enable AI Gateway logging", description: "AI Gateway logs provide request visibility for debugging, model usage review, and incident analysis.", evidence: { loggingEnabled: gateway.loggingEnabled ?? false }, recommendation: "Enable AI Gateway logging for production traffic and review retention/privacy settings." });
  if (gateway.cachingEnabled !== true) recommendations.push({ id: `${gateway.id}.caching`, severity: "low", title: "Consider AI Gateway caching", description: "Caching repeated AI responses can reduce model latency and cost when prompts are safe to cache.", evidence: { cachingEnabled: gateway.cachingEnabled ?? false }, recommendation: "Enable caching for deterministic or repeated prompts where response reuse is acceptable." });
  if (gateway.rateLimitingEnabled !== true) recommendations.push({ id: `${gateway.id}.rate_limits`, severity: "medium", title: "Configure AI Gateway rate limits", description: "Rate limits help protect gateways from unexpected traffic spikes, runaway clients, and abuse.", evidence: { rateLimitingEnabled: gateway.rateLimitingEnabled ?? false }, recommendation: "Define gateway rate limits by model, user, application, or traffic class for production AI workloads." });
  if (gateway.spendLimitsEnabled !== true) recommendations.push({ id: `${gateway.id}.spend_limits`, severity: "medium", title: "Configure AI Gateway spend limits", description: "Spend limits cap estimated AI costs and can stop requests when configured budgets are exceeded.", evidence: { spendLimitsEnabled: gateway.spendLimitsEnabled ?? false }, recommendation: "Add cost-based spend limits scoped to gateway, model, provider, or application metadata." });
  return recommendations;
}

function stringMetadata(metadata: Record<string, unknown>, keys: string[]) {
  for (const key of keys) if (typeof metadata[key] === "string" && metadata[key]) return metadata[key] as string;
  return undefined;
}

function booleanMetadata(metadata: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "boolean") return value;
    if (typeof value === "object" && value !== null) {
      const nested = value as Record<string, unknown>;
      if (typeof nested.enabled === "boolean") return nested.enabled;
      if (typeof nested.value === "boolean") return nested.value;
    }
  }
  return undefined;
}
