import { Link } from "react-router";

const checkGroups = [
  { area: "Applications", checks: ["Worker-first application discovery", "Routes and custom domains", "Bindings and connected resources", "Application source-code audit coverage"] },
  { area: "Workers", checks: ["Compatibility date recency", "Broad Worker routes", "Observability and logging", "Environment variable posture", "Direct Cloudflare API calls from runtime code"] },
  { area: "D1", checks: ["Database storage versus limit", "Tables and indexes", "Missing primary keys", "Likely missing indexes", "Slow or inefficient query samples"] },
  { area: "KV", checks: ["Sampled key inventory", "TTL usage", "Metadata usage for list-heavy access", "Shared namespace coupling"] },
  { area: "Durable Objects", checks: ["Storage usage when available", "Observability coverage", "Shared namespace risk", "Request and CPU metrics"] },
  { area: "AI Gateway / Workers AI", checks: ["Gateway adoption", "Logging", "Caching", "Rate limits", "Spend limits", "Workers AI binding usage"] },
  { area: "Limits and usage", checks: ["Account resource counts", "Product resource limits", "HTTP error rate", "DNS record footprint", "API activity signals"] },
  { area: "Security", checks: ["Always Use HTTPS", "SSL/TLS mode", "DNSSEC", "Plaintext secret-like source content", "Security-related source architecture findings"] },
  { area: "Source code", checks: ["Wrangler configuration parsing", "Compatibility date from source", "Cloudflare binding usage", "Observability configuration", "AI-assisted cost, primitive, and security review"] },
];

export function ChecksPage() {
  return (
    <section className="front-page checks-page">
      <div className="front-nav"><div className="cf-logo">☁</div><strong>DashDoctor</strong><Link to="/">Home</Link></div>
      <div className="section-heading">
        <h1>Checks</h1>
        <p>DashDoctor combines account telemetry, Worker bindings, product metadata, usage graphs, and optional source-code review to produce evidence-backed recommendations.</p>
      </div>
      <div className="data-table-wrap">
        <table className="data-table checks-table">
          <thead><tr><th>Area</th><th>Checks</th></tr></thead>
          <tbody>{checkGroups.map((group) => <tr key={group.area}><td><strong>{group.area}</strong></td><td>{group.checks.join(" · ")}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}
