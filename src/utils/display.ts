export function formatNumber(value: number) {
  return Intl.NumberFormat("en", { notation: value >= 1000000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

export function formatMoney(value: number, currency: string) {
  return Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
}

export function displayResourceType(type: string) {
  const labels: Record<string, string> = {
    d1: "D1 Database",
    kv_namespace: "KV Namespace",
    workflow: "Workflow",
    r2_bucket: "R2 Bucket",
    queue: "Queue",
    durable_object: "Durable Object",
    service_binding: "Service Binding",
    dispatch_namespace: "Dispatch Namespace",
    domain: "Domain",
    tail_consumer: "Tail Consumer",
    route: "Route",
    vectorize: "Vectorize Index",
    hyperdrive: "Hyperdrive",
    analytics_engine: "Analytics Engine",
    ai: "Workers AI",
    ai_gateway: "AI Gateway",
    browser: "Browser Rendering",
    secret: "Secret",
    environment_variable: "Environment Variable",
    unknown_binding: "Binding",
    worker: "Worker",
  };
  return labels[type] ?? type.replace(/_/g, " ");
}
