export type CloudflareBestPractice = {
  id: string;
  title: string;
  topics: string[];
  productHints: string[];
  guidance: string;
  evidenceSignals: string[];
  sourceUrls: string[];
};

const WORKERS_BEST_PRACTICES_URL = "https://developers.cloudflare.com/workers/best-practices/workers-best-practices/";
const CLOUDFLARE_SKILLS_URL = "https://github.com/cloudflare/skills";

const BEST_PRACTICES: CloudflareBestPractice[] = [
  {
    id: "workers.compatibility-date",
    title: "Keep Workers compatibility dates current",
    topics: ["workers-config", "compatibility-date", "deployment"],
    productHints: ["workers", "wrangler"],
    guidance: "Set compatibility_date in Wrangler configuration and update it periodically after testing so the Worker receives current runtime features and fixes.",
    evidenceSignals: ["wrangler configuration missing compatibility_date", "compatibility_date significantly older than the current date"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/configuration/compatibility-dates/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.nodejs-compat",
    title: "Enable nodejs_compat when code or dependencies require Node built-ins",
    topics: ["workers-config", "nodejs-compat", "deployment"],
    productHints: ["workers", "wrangler"],
    guidance: "Use compatibility_flags: [\"nodejs_compat\"] when the Worker or its dependencies import Node.js built-ins such as node:crypto, node:buffer, or node:stream.",
    evidenceSignals: ["imports from node:* modules", "package dependencies commonly requiring Node.js built-ins", "missing nodejs_compat flag"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/runtime-apis/nodejs/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.generated-env-types",
    title: "Generate binding types from Wrangler configuration",
    topics: ["workers-config", "bindings", "type-safety"],
    productHints: ["workers", "wrangler"],
    guidance: "Run wrangler types and use the generated Env type instead of hand-writing interfaces that can drift from configured bindings.",
    evidenceSignals: ["manual Env interface", "worker-configuration.d.ts missing", "binding names in code differ from Wrangler"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/wrangler/commands/general/#types", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.secrets",
    title: "Store secrets outside source and Wrangler vars",
    topics: ["security", "secrets", "workers-config"],
    productHints: ["workers", "wrangler"],
    guidance: "Use Cloudflare Worker secrets or Secrets Store for credentials. Keep only non-secret configuration in vars and source code.",
    evidenceSignals: ["API keys or tokens in source", "secret-looking values under vars", "Authorization bearer token literals"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/configuration/secrets/", "https://developers.cloudflare.com/secrets-store/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.environments",
    title: "Configure deployment environments deliberately",
    topics: ["workers-config", "deployment", "environments"],
    productHints: ["workers", "wrangler"],
    guidance: "Declare non-inheritable bindings and vars per Wrangler environment and avoid accidental production use of the root Worker when staging/production environments are intended.",
    evidenceSignals: ["env.production or env.staging exists with missing bindings", "root Worker bindings differ unexpectedly", "routes only configured at root"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/wrangler/environments/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.routing",
    title: "Use routes and custom domains for the right deployment shape",
    topics: ["workers-config", "deployment", "routing"],
    productHints: ["workers", "wrangler"],
    guidance: "Use custom domains when the Worker is the origin. Use routes when the Worker sits in front of an existing proxied origin.",
    evidenceSignals: ["route configuration without custom_domain for origin-only worker", "broad route patterns", "route patterns that may not match expected hostnames"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/configuration/routing/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.streaming",
    title: "Stream large or unknown-size request and response bodies",
    topics: ["performance", "reliability", "streaming"],
    productHints: ["workers", "r2"],
    guidance: "Avoid buffering unbounded bodies with text(), json(), arrayBuffer(), or blob(). Stream bodies or enforce a maximum size before reading.",
    evidenceSignals: ["await response.text() on upstream response", "await request.arrayBuffer() without size limit", "proxying R2 or fetch response through memory"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/runtime-apis/streams/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.bindings-over-rest",
    title: "Use Cloudflare bindings instead of REST APIs from Workers",
    topics: ["architecture", "bindings-over-rest", "cost", "security"],
    productHints: ["workers", "d1", "kv", "r2", "queues", "workflows", "workers-ai", "vectorize", "durable-objects"],
    guidance: "Prefer in-process bindings for Cloudflare services. Bindings avoid network hops, token exposure, authentication overhead, and extra latency.",
    evidenceSignals: ["api.cloudflare.com/client/v4 calls from runtime code", "Cloudflare API token available to Worker", "REST calls to D1, KV, R2, Queues, AI, Vectorize, or Workflows"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/runtime-apis/bindings/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.background-work",
    title: "Move retryable or long-running work to Queues and Workflows",
    topics: ["architecture", "background-work", "reliability", "cost"],
    productHints: ["workers", "queues", "workflows"],
    guidance: "Use Queues for decoupled single-step jobs and Workflows for durable multi-step processes instead of blocking request paths.",
    evidenceSignals: ["request handler performs many sequential external calls", "manual retry loops", "long-running jobs inside fetch handler"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/queues/", "https://developers.cloudflare.com/workflows/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.service-bindings",
    title: "Use service bindings for Worker-to-Worker communication",
    topics: ["architecture", "bindings", "service-bindings"],
    productHints: ["workers"],
    guidance: "Call other Workers through service bindings instead of public HTTP URLs when the services are both on Workers.",
    evidenceSignals: ["fetch to another same-account Worker hostname", "public HTTP call between internal Workers", "missing services binding in Wrangler"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.hyperdrive",
    title: "Use Hyperdrive for external SQL databases",
    topics: ["architecture", "performance", "database"],
    productHints: ["workers", "hyperdrive"],
    guidance: "Use Hyperdrive for external PostgreSQL or MySQL connections from Workers to reduce connection setup latency and manage pooling.",
    evidenceSignals: ["postgres:// or mysql:// connection string in Worker", "pg or mysql client without hyperdrive binding", "database credentials in source"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/hyperdrive/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "durable-objects.websockets",
    title: "Use Durable Objects for reliable WebSocket state",
    topics: ["architecture", "reliability", "websockets"],
    productHints: ["durable-objects", "workers"],
    guidance: "Use Durable Objects with the WebSocket hibernation API for long-lived, stateful WebSocket connections.",
    evidenceSignals: ["Worker upgrades to WebSocket without Durable Object", "in-memory connection registry in Worker global scope", "ws.accept() instead of Durable Object hibernation"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/durable-objects/best-practices/websockets/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.static-assets",
    title: "Use Workers Static Assets for new static/full-stack deployments",
    topics: ["architecture", "deployment", "static-assets"],
    productHints: ["workers", "pages", "assets"],
    guidance: "Use Workers Static Assets for new static sites, SPAs, and full-stack apps on Cloudflare unless there is a concrete reason to stay on Pages.",
    evidenceSignals: ["static build output without assets binding", "Pages-era deployment shape in new Worker app", "manual static file serving"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/static-assets/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.observability",
    title: "Enable Workers Logs and Traces before production",
    topics: ["observability", "workers-config", "reliability"],
    productHints: ["workers", "wrangler"],
    guidance: "Configure observability in Wrangler and use structured JSON logs so production incidents can be diagnosed with already-collected logs and traces.",
    evidenceSignals: ["missing observability config", "console logs are unstructured strings", "no error logging around critical path"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/observability/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.global-state",
    title: "Do not store request-scoped state in module globals",
    topics: ["reliability", "security", "global-state"],
    productHints: ["workers"],
    guidance: "Workers reuse isolates across requests. Pass request-scoped state through function arguments instead of mutable module-level variables.",
    evidenceSignals: ["module-level mutable variables assigned in fetch", "current user/session stored globally", "request-specific data reused across handlers"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/observability/errors/#cannot-perform-io-on-behalf-of-a-different-request", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.floating-promises",
    title: "Await, return, or waitUntil all Promises",
    topics: ["reliability", "floating-promises", "background-work"],
    productHints: ["workers"],
    guidance: "Do not leave Promises floating. Await work that affects the response and use ctx.waitUntil for post-response work.",
    evidenceSignals: ["fetch(...) without await/return/waitUntil", "env binding writes not awaited", "async task started and ignored"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/runtime-apis/context/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.web-crypto",
    title: "Use Web Crypto for tokens and secret comparisons",
    topics: ["security", "web-crypto"],
    productHints: ["workers"],
    guidance: "Use crypto.randomUUID(), crypto.getRandomValues(), and timing-safe comparisons for security-sensitive randomness and token verification. Do not use Math.random for tokens.",
    evidenceSignals: ["Math.random used for token/session/code generation", "direct comparison of API keys or HMAC signatures", "hand-rolled random strings"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, "https://developers.cloudflare.com/workers/runtime-apis/web-crypto/", CLOUDFLARE_SKILLS_URL],
  },
  {
    id: "workers.error-handling",
    title: "Use explicit error handling instead of passThroughOnException",
    topics: ["reliability", "security", "error-handling"],
    productHints: ["workers"],
    guidance: "Avoid ctx.passThroughOnException as normal error handling. Use explicit try/catch blocks and structured error responses/logging.",
    evidenceSignals: ["ctx.passThroughOnException()", "uncaught critical path errors", "errors hidden by fallback origin behavior"],
    sourceUrls: [WORKERS_BEST_PRACTICES_URL, CLOUDFLARE_SKILLS_URL],
  },
];

export function getCloudflareBestPractices(input: { topics?: string[]; productHints?: string[] } = {}) {
  const topics = normalizeTerms(input.topics);
  const productHints = normalizeTerms(input.productHints);
  const scored = BEST_PRACTICES.map((practice) => ({ practice, score: scorePractice(practice, topics, productHints) }))
    .filter((item) => item.score > 0 || (!topics.length && !productHints.length))
    .sort((a, b) => b.score - a.score || a.practice.id.localeCompare(b.practice.id));
  return scored.slice(0, 10).map((item) => item.practice);
}

function scorePractice(practice: CloudflareBestPractice, topics: string[], productHints: string[]) {
  const practiceTopics = new Set(practice.topics.map(normalizeTerm));
  const practiceProducts = new Set(practice.productHints.map(normalizeTerm));
  return topics.filter((topic) => practiceTopics.has(topic)).length * 2 + productHints.filter((product) => practiceProducts.has(product)).length;
}

function normalizeTerms(values: string[] | undefined) {
  return (values ?? []).map(normalizeTerm).filter(Boolean);
}

function normalizeTerm(value: string) {
  return value.trim().toLowerCase().replace(/[_\s]+/g, "-");
}
