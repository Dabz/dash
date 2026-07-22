import type { AuditFacts, AuditFinding } from "../types";
import { planLimit } from "./limits-catalog";
import { makeFinding } from "./findings";

export async function evaluateRules(auditRunId: string, facts: AuditFacts) {
  const findings: AuditFinding[] = [];
  const accountName = facts.account?.name ?? "Cloudflare account";
  const planName = facts.account?.planName;

  if (facts.workers.length >= planLimit(planName, "scripts") * 0.8) {
    findings.push(await makeFinding({
      auditRunId,
      moduleKey: "limits",
      category: "limits",
      severity: "medium",
      resourceType: "account",
      resourceId: facts.account?.id ?? "account",
      resourceName: accountName,
      title: "Workers script count is approaching the account limit",
      description: "The account is close to the documented Workers script limit for its plan.",
      evidence: { workers: facts.workers.length, limit: planLimit(planName, "scripts"), planName },
      recommendation: "Archive unused Workers, consolidate small edge functions, or evaluate Workers for Platforms if this is multi-tenant usage.",
      docsUrl: "https://developers.cloudflare.com/workers/platform/limits/",
    }));
  }

  for (const limit of facts.limitCards) {
    if (limit.limit > 0 && limit.current / limit.limit >= 0.8) {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "limits",
        category: "limits",
        severity: limit.current >= limit.limit ? "high" : "medium",
        resourceType: "limit",
        resourceId: limit.id,
        resourceName: limit.label,
        title: `${limit.label} is close to its tracked limit`,
        description: "DashDoctor detected usage that is approaching a known or derived operational limit.",
        evidence: { current: limit.current, limit: limit.limit, unit: limit.unit, source: limit.source },
        recommendation: "Review current usage, remove unused resources, or request/plan for a limit increase before this blocks deployment or traffic growth.",
        docsUrl: limit.docsUrl,
      }));
    }
  }

  if (facts.errorAnalytics && facts.errorAnalytics.totalRequests > 0 && facts.errorAnalytics.errorRate >= 0.02) {
    findings.push(await makeFinding({
      auditRunId,
      moduleKey: "analytics",
      category: "deployment",
      severity: facts.errorAnalytics.errorRate >= 0.05 ? "high" : "medium",
      resourceType: "account",
      resourceId: facts.account?.id ?? "account",
      resourceName: accountName,
      title: "HTTP error rate is elevated",
      description: "The last 7 days of HTTP analytics show a high share of 4xx/5xx error entries, which can indicate broken routes, origin issues, blocked traffic, or client integration problems.",
      evidence: {
        totalRequests: facts.errorAnalytics.totalRequests,
        errorRequests: facts.errorAnalytics.errorRequests,
        errorRate: facts.errorAnalytics.errorRate,
        source: facts.errorAnalytics.source,
        topStatuses: facts.errorAnalytics.byStatus.slice(0, 5),
      },
      recommendation: "Inspect the top error statuses, correlate them with recent deployments and WAF/security events, and review affected zones in Log Explorer or HTTP Traffic analytics.",
      docsUrl: "https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/",
    }));
  }

  for (const check of facts.bestPractices) {
    if (check.status !== "warning" && check.status !== "failed") continue;
    const compatibilityDateEvidence = check.title === "Use a recent Workers compatibility date" ? workerCompatibilityEvidence(facts, check.resourceName) : {};
    findings.push(await makeFinding({
      auditRunId,
      moduleKey: "best_practices",
      category: check.category === "security" ? "security" : "deployment",
      severity: check.status === "failed" ? "medium" : "low",
      confidence: "medium",
      resourceType: "best_practice",
      resourceId: check.id,
      resourceName: check.resourceName,
      title: check.title,
      description: "DashDoctor compared this account against Cloudflare best-practice guidance from the Cloudflare skills repository and detected an improvement opportunity.",
      evidence: { status: check.status, category: check.category, source: check.sourceUrl, ...compatibilityDateEvidence },
      recommendation: check.recommendation,
      docsUrl: check.sourceUrl,
    }));
  }

  if (facts.billing?.source === "api" && facts.billing.subscriptions.length > 0 && facts.usage.length === 0) {
    findings.push(await makeFinding({
      auditRunId,
      moduleKey: "billing",
      category: "cost",
      severity: "info",
      confidence: "low",
      resourceType: "account",
      resourceId: facts.account?.id ?? "account",
      resourceName: accountName,
      title: "Billing subscriptions detected without matching usage signals",
      description: "The billing API returned subscriptions, but DashDoctor could not collect enough usage data to compare utilization against spend.",
      evidence: { subscriptions: facts.billing.subscriptions.map((item) => ({ product: item.product, status: item.status, amount: item.amount, currency: item.currency })) },
      recommendation: "Review subscription utilization in the Cloudflare dashboard and ensure analytics scopes are available for future audits.",
    }));
  }

  for (const database of facts.d1Databases) {
    for (const recommendation of database.recommendations) {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "d1",
        category: recommendation.id.includes("missing_index") || recommendation.id.includes("primary_key") ? "data modeling" : "limits",
        severity: recommendation.severity,
        confidence: recommendation.id.includes("missing_index") ? "medium" : "high",
        resourceType: "d1",
        resourceId: database.id,
        resourceName: recommendation.table ? `${database.name}.${recommendation.table}` : database.name,
        title: recommendation.title,
        description: recommendation.description,
        evidence: { databaseId: database.id, databaseName: database.name, ...recommendation.evidence },
        recommendation: recommendation.recommendation,
        docsUrl: "https://developers.cloudflare.com/d1/",
      }));
    }
  }

  for (const product of [...facts.kvNamespaces, ...facts.aiBindings, ...facts.aiGateways, ...facts.vectorizeIndexes, ...facts.durableObjects]) {
    for (const recommendation of product.recommendations) {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: productModuleKey(product),
        category: productFindingCategory(product),
        severity: recommendation.severity,
        confidence: "medium",
        resourceType: productModuleKey(product),
        resourceId: product.id,
        resourceName: product.name,
        title: recommendation.title,
        description: recommendation.description,
        evidence: recommendation.evidence,
        recommendation: recommendation.recommendation,
        docsUrl: productDocsUrl(product),
      }));
    }
  }

  for (const zone of facts.zones) {
    if (zone.status === "active" && zone.sslMode && !["full", "strict", "full_strict"].includes(zone.sslMode.toLowerCase())) {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "security",
        category: "security",
        severity: "high",
        resourceType: "zone",
        resourceId: zone.id,
        resourceName: zone.name,
        title: "SSL/TLS mode is weaker than Full Strict",
        description: "Flexible or Off SSL modes can hide origin security issues and weaken end-to-end encryption.",
        evidence: { sslMode: zone.sslMode },
        recommendation: "Install a valid origin certificate and move the zone to Full (strict) SSL/TLS mode.",
        docsUrl: "https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/",
      }));
    }
    if (zone.status === "active" && zone.alwaysUseHttps && zone.alwaysUseHttps !== "on") {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "security",
        category: "security",
        severity: "medium",
        resourceType: "zone",
        resourceId: zone.id,
        resourceName: zone.name,
        title: "Always Use HTTPS is disabled",
        description: "Visitors can still reach HTTP URLs unless application code redirects them consistently.",
        evidence: { alwaysUseHttps: zone.alwaysUseHttps },
        recommendation: "Enable Always Use HTTPS or define an equivalent Redirect Rule for production hostnames.",
        docsUrl: "https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/",
      }));
    }
    if (zone.status === "active" && zone.dnssecStatus && zone.dnssecStatus !== "active") {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "security",
        category: "security",
        severity: "low",
        resourceType: "zone",
        resourceId: zone.id,
        resourceName: zone.name,
        title: "DNSSEC is not active",
        description: "DNSSEC helps protect DNS answers from tampering for resolvers that validate signatures.",
        evidence: { dnssecStatus: zone.dnssecStatus },
        recommendation: "Enable DNSSEC and publish the DS record at the registrar if the domain and registrar support it.",
        docsUrl: "https://developers.cloudflare.com/dns/dnssec/",
      }));
    }
    if (zone.dnsOnlyRecords > zone.proxiedRecords && zone.dnsOnlyRecords > 3) {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "anti_patterns",
        category: "anti-patterns",
        severity: "medium",
        resourceType: "zone",
        resourceId: zone.id,
        resourceName: zone.name,
        title: "Many DNS records bypass Cloudflare proxying",
        description: "DNS-only records can expose origins and bypass WAF, caching, bot controls, and DDoS protections.",
        evidence: { dnsOnlyRecords: zone.dnsOnlyRecords, proxiedRecords: zone.proxiedRecords },
        recommendation: "Review DNS-only A, AAAA, and CNAME records and proxy public web hostnames where Cloudflare protections are expected.",
        docsUrl: "https://developers.cloudflare.com/dns/manage-dns-records/reference/proxied-dns-records/",
      }));
    }
    if (typeof zone.cacheHitRatio === "number" && zone.cacheHitRatio < 0.35) {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "cost",
        category: "cost",
        severity: "medium",
        resourceType: "zone",
        resourceId: zone.id,
        resourceName: zone.name,
        title: "Cache hit ratio is low",
        description: "Low cache efficiency can increase origin load, latency, and upstream egress costs.",
        evidence: { cacheHitRatio: zone.cacheHitRatio },
        recommendation: "Review cache rules, cache-control headers, and static asset routing to improve cacheable traffic.",
        docsUrl: "https://developers.cloudflare.com/cache/",
      }));
    }
  }

  for (const worker of facts.workers) {
    if (worker.compatibilityDate && worker.compatibilityDate < "2025-01-01") {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "deployment",
        category: "deployment",
        severity: "low",
        resourceType: "worker",
        resourceId: worker.id,
        resourceName: worker.name,
        title: "Worker compatibility date is old",
        description: "Old compatibility dates can miss runtime improvements and make future upgrades harder.",
        evidence: { compatibilityDate: worker.compatibilityDate, latestCompatibilityDate: latestCompatibilityDate() },
        recommendation: "Test the Worker with a recent compatibility date and update it during the next deployment cycle.",
        docsUrl: "https://developers.cloudflare.com/workers/configuration/compatibility-dates/",
      }));
    }
    if (worker.broadRouteCount > 0) {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "cost",
        category: "cost",
        severity: "medium",
        resourceType: "worker",
        resourceId: worker.id,
        resourceName: worker.name,
        title: "Worker has broad routes that may invoke on unnecessary traffic",
        description: "Broad route patterns can increase invocation volume and route static assets through compute unnecessarily.",
        evidence: { broadRouteCount: worker.broadRouteCount, routeCount: worker.routeCount },
        recommendation: "Narrow Worker routes to application paths and serve static assets from cache, Workers Static Assets, or R2 where appropriate.",
        docsUrl: "https://developers.cloudflare.com/workers/configuration/routing/routes/",
      }));
    }
    if (worker.environmentVariables >= planLimit(planName, "envVars") * 0.8) {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: "limits",
        category: "limits",
        severity: "low",
        resourceType: "worker",
        resourceId: worker.id,
        resourceName: worker.name,
        title: "Worker environment variable count is near the limit",
        description: "Approaching environment variable limits can block future configuration changes.",
        evidence: { environmentVariables: worker.environmentVariables, limit: planLimit(planName, "envVars") },
        recommendation: "Group related non-secret configuration into JSON where practical and move secrets into dedicated secret bindings.",
        docsUrl: "https://developers.cloudflare.com/workers/platform/limits/",
      }));
    }
  }

  for (const visibility of facts.visibility) {
    if (visibility.status !== "complete") {
      findings.push(await makeFinding({
        auditRunId,
        moduleKey: visibility.module,
        category: visibility.module === "analytics" ? "cost" : "deployment",
        severity: "info",
        confidence: "high",
        resourceType: "audit_module",
        resourceId: visibility.module,
        resourceName: visibility.module,
        title: `Audit module ${visibility.module} has limited visibility`,
        description: visibility.message,
        evidence: { status: visibility.status, module: visibility.module },
        recommendation: "Reconnect with the required read permissions if you want DashDoctor to include this surface area in future audits.",
      }));
    }
  }

  return findings;
}

function latestCompatibilityDate() {
  return new Date().toISOString().slice(0, 10);
}

function workerCompatibilityEvidence(facts: AuditFacts, workerName: string) {
  const worker = facts.workers.find((item) => item.name === workerName);
  return { compatibilityDate: worker?.compatibilityDate, latestCompatibilityDate: latestCompatibilityDate() };
}

function productModuleKey(product: { vectorLimit?: number; storageLimitBytes?: number; utilizationSource?: string; sampledKeys?: unknown[]; loggingEnabled?: boolean }) {
  if ("sampledKeys" in product) return "kv";
  if ("utilizationSource" in product || "loggingEnabled" in product) return "ai";
  if ("vectorLimit" in product) return "vectorize";
  if ("storageLimitBytes" in product) return "durable_objects";
  return "deployment";
}

function productFindingCategory(product: { vectorLimit?: number; storageLimitBytes?: number; utilizationSource?: string; sampledKeys?: unknown[]; loggingEnabled?: boolean }) {
  if ("utilizationSource" in product || "loggingEnabled" in product) return "cost";
  if ("vectorLimit" in product) return "limits";
  if ("sampledKeys" in product) return "maintainability";
  return "reliability";
}

function productDocsUrl(product: { vectorLimit?: number; storageLimitBytes?: number; utilizationSource?: string; sampledKeys?: unknown[]; loggingEnabled?: boolean }) {
  if ("sampledKeys" in product) return "https://developers.cloudflare.com/kv/";
  if ("utilizationSource" in product) return "https://developers.cloudflare.com/workers-ai/platform/pricing/";
  if ("loggingEnabled" in product) return "https://developers.cloudflare.com/ai-gateway/";
  if ("vectorLimit" in product) return "https://developers.cloudflare.com/vectorize/";
  if ("storageLimitBytes" in product) return "https://developers.cloudflare.com/durable-objects/";
  return undefined;
}
