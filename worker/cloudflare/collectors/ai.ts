import type { AIGatewayAnalysis, AIAnalysis, DiscoveredApplication, ProductRecommendation } from "../../types";
import { CloudflareApiClient } from "../rest-client";

const WORKERS_AI_FREE_NEURONS_PER_DAY = 10_000;
const WORKERS_AI_PAID_RATE_USD_PER_THOUSAND_NEURONS = 0.011;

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
    const cacheTtl = numberMetadata(gateway, ["cache_ttl"]);
    const cachingEnabled = (cacheTtl ?? 0) > 0;
    const analysis: AIGatewayAnalysis = {
      id,
      name,
      slug: stringMetadata(gateway, ["slug"]),
      cacheTtl,
      cacheEnabled: cachingEnabled,
      cachingEnabled,
      createdAt: stringMetadata(gateway, ["created_at", "created_on"]),
      updatedAt: stringMetadata(gateway, ["updated_at", "modified_at", "modified_on"]),
      loggingEnabled: booleanMetadata(gateway, ["collect_logs", "logging", "logs", "logging_enabled"]),
      hasLogPush: booleanMetadata(gateway, ["logpush", "logpush_enabled"]),
      rateLimitingEnabled: booleanMetadata(gateway, ["rate_limiting", "rateLimits", "rate_limits", "rate_limiting_enabled"]),
      spendLimitsEnabled: booleanMetadata(gateway, ["spend_limits", "spendLimits", "budgets", "budget", "spend_limits_enabled"]),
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
  void gateways;
  const aiApps = applications.filter((application) => application.resources.some((resource) => resource.resourceType === "ai"));
  if (!aiApps.length) return [];
  const analysesByBinding = new Map<string, AIAnalysis & { bindingNamesSet: Set<string>; applicationNamesSet: Set<string> }>();
  for (const application of aiApps) {
    for (const resource of application.resources.filter((item) => item.resourceType === "ai")) {
      const id = resource.resourceId || resource.bindingName || resource.resourceName || "workers-ai";
      const existing = analysesByBinding.get(id) ?? { id, name: resource.bindingName ?? resource.resourceName ?? id, bindingNames: [], applicationNames: [], bindingNamesSet: new Set<string>(), applicationNamesSet: new Set<string>(), freeAllocationNeuronsPerDay: WORKERS_AI_FREE_NEURONS_PER_DAY, paidRateUsdPerThousandNeurons: WORKERS_AI_PAID_RATE_USD_PER_THOUSAND_NEURONS, utilizationSource: "unavailable", recommendations: [], visibility: "partial", notes: ["Workers AI neuron and cost utilization is available in the Workers AI dashboard, but per-binding utilization was not available through the collected account APIs."] };
      if (resource.bindingName) existing.bindingNamesSet.add(resource.bindingName);
      existing.applicationNamesSet.add(application.name);
      analysesByBinding.set(id, existing);
    }
  }
  return Array.from(analysesByBinding.values()).map((analysis) => {
    analysis.bindingNames = Array.from(analysis.bindingNamesSet);
    analysis.applicationNames = Array.from(analysis.applicationNamesSet);
    analysis.recommendations = buildAIRecommendations();
    return { id: analysis.id, name: analysis.name, bindingNames: analysis.bindingNames, applicationNames: analysis.applicationNames, neuronUsage: analysis.neuronUsage, estimatedCostUsd: analysis.estimatedCostUsd, freeAllocationNeuronsPerDay: analysis.freeAllocationNeuronsPerDay, paidRateUsdPerThousandNeurons: analysis.paidRateUsdPerThousandNeurons, utilizationSource: analysis.utilizationSource, recommendations: analysis.recommendations, visibility: analysis.visibility, notes: analysis.notes };
  });
}

function buildAIRecommendations(): ProductRecommendation[] {
  return [];
}

function buildAIGatewayRecommendations(gateway: AIGatewayAnalysis): ProductRecommendation[] {
  const recommendations: ProductRecommendation[] = [];
  if (gateway.loggingEnabled !== true) recommendations.push({ id: `${gateway.id}.logging`, severity: "medium", title: "Enable AI Gateway logging", description: "AI Gateway logs provide request visibility for debugging, model usage review, and incident analysis.", evidence: { loggingEnabled: gateway.loggingEnabled ?? false }, recommendation: "Enable AI Gateway logging for production traffic and review retention/privacy settings." });
  if (gateway.cachingEnabled !== true) recommendations.push({ id: `${gateway.id}.caching`, severity: "low", title: "Consider AI Gateway caching", description: "Caching repeated AI responses can reduce model latency and cost when prompts are safe to cache.", evidence: { cachingEnabled: gateway.cachingEnabled ?? false }, recommendation: "Enable caching for deterministic or repeated prompts where response reuse is acceptable." });
  if (gateway.rateLimitingEnabled !== true) recommendations.push({ id: `${gateway.id}.rate_limits`, severity: "medium", title: "Configure AI Gateway rate limits", description: "Rate limits help protect gateways from unexpected traffic spikes, runaway clients, and abuse.", evidence: { rateLimitingEnabled: gateway.rateLimitingEnabled ?? false }, recommendation: "Define gateway rate limits by model, user, application, or traffic class for production AI workloads." });
  if (gateway.spendLimitsEnabled !== true) recommendations.push({ id: `${gateway.id}.spend_limits`, severity: "medium", title: "Configure AI Gateway spend limits", description: "Spend limits cap estimated AI costs and can stop requests when configured budgets are exceeded.", evidence: { spendLimitsEnabled: gateway.spendLimitsEnabled ?? false }, recommendation: "Add cost-based spend limits scoped to gateway, model, provider, or application metadata." });
  return recommendations;
}

function numberMetadata(metadata: Record<string, unknown>, keys: string[]) {
  const value = stringMetadata(metadata, keys);
  if (!value) return undefined
  return Number(value);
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
