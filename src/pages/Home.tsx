import { Link } from "react-router";
import { usePrimaryAccount } from "../hooks/usePrimaryAccount";
import { EmptyState, StatusCard } from "../components/LoadingStates";
import { AccountOverviewForAccount } from "./account/AccountOverview";

export function Home() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading Cloudflare account" />;
  if (primary.session?.authenticated && primary.account) return <AccountOverviewForAccount accountId={primary.account.accountId} primary />;
  if (primary.session?.authenticated && !primary.account) return <EmptyState title="No Cloudflare account available" cta="Reconnect Cloudflare Dash" href="/api/oauth/start" />;

  return (
    <section className="front-page">
      <div className="front-nav"><Link className="front-brand" to="/"><div className="cf-logo">☁</div><strong>DashDoctor</strong></Link><nav><a href="#benefits">Benefits</a><a href="#workflow">Workflow</a><a href="#coverage">Coverage</a><Link to="/checks">Checks</Link></nav><a className="front-login" href="/api/oauth/start">Log in</a></div>

      <div className="front-hero landing-hero">
        <div className="hero-copy">
          <p className="eyebrow">Cloudflare application intelligence</p>
          <h1>Turn your Cloudflare account into an application map with actionable recommendations.</h1>
          <p className="lede">DashDoctor connects to Cloudflare Dash, discovers Workers-first applications, maps their bindings and products, audits source code, and turns platform signals into prioritized recommendations.</p>
          <div className="actions"><a className="primary" href="/api/oauth/start">Log in with Cloudflare Dash</a><a className="secondary" href="#workflow">See how it works</a></div>
          <div className="hero-badges"><span>Read-only account review</span><span>Source-aware recommendations</span><span>Workers, D1, KV, AI, DO</span></div>
        </div>
        <div className="hero-panel" aria-label="DashDoctor recommendation preview">
          <div className="panel-top"><span>Application health</span><strong>dash-api</strong></div>
          <div className="score-orbit"><strong>84</strong><span>architecture score</span></div>
          <div className="panel-list">
            <p><span className="severity-dot high" />D1 query reads are high for one table</p>
            <p><span className="severity-dot medium" />Worker observability is not configured</p>
            <p><span className="severity-dot low" />Compatibility date is getting stale</p>
          </div>
          <div className="panel-footer"><span>Source audit</span><strong>3 new recommendations</strong></div>
        </div>
      </div>

      <div className="landing-strip" aria-label="DashDoctor audit outputs">
        <article><strong>Applications</strong><span>Worker-first service maps</span></article>
        <article><strong>Usage</strong><span>Limits, costs, and trends</span></article>
        <article><strong>Source</strong><span>Wrangler and code review</span></article>
        <article><strong>Action plan</strong><span>Prioritized remediation</span></article>
      </div>

      <div className="landing-section split-section" id="benefits">
        <div><p className="eyebrow">Why teams use it</p><h2>Cloudflare accounts grow faster than diagrams stay current.</h2><p>DashDoctor rebuilds the application picture directly from Cloudflare resources, then overlays source code and usage signals so teams can see what matters now.</p></div>
        <div className="benefit-grid">
          <article><span>01</span><h3>Know what belongs together</h3><p>Group Workers, routes, domains, service bindings, D1 databases, KV namespaces, Durable Objects, Queues, Vectorize, and Workers AI into application views.</p></article>
          <article><span>02</span><h3>Find risk before incidents</h3><p>Surface stale compatibility dates, missing observability, weak TLS settings, broad routes, missing source audits, and secret-like values in uploaded code.</p></article>
          <article><span>03</span><h3>Connect usage to posture</h3><p>Review product limits, D1 storage and query behavior, KV usage patterns, Durable Object metrics, and Workers AI neuron pricing.</p></article>
          <article><span>04</span><h3>Make recommendations useful</h3><p>Every finding includes evidence, resource context, severity, and a concrete remediation so teams can move from audit to action.</p></article>
        </div>
      </div>

      <div className="landing-section workflow-section" id="workflow">
        <div className="center-heading"><p className="eyebrow">Workflow</p><h2>From Cloudflare login to prioritized remediation.</h2></div>
        <div className="workflow-grid">
          <article><span>1</span><h3>Connect Cloudflare</h3><p>Authenticate with Cloudflare Dash and select the account to inspect.</p></article>
          <article><span>2</span><h3>Run account audit</h3><p>Collect Workers, bindings, products, zones, usage, limits, and recent activity.</p></article>
          <article><span>3</span><h3>Add source context</h3><p>Upload a zip or Git URL so the source auditor can read Wrangler config and inspect files on demand.</p></article>
          <article><span>4</span><h3>Act on findings</h3><p>Sort recommendations by severity, application, category, and product to plan remediation.</p></article>
        </div>
      </div>

      <div className="landing-section" id="coverage">
        <div className="center-heading"><p className="eyebrow">Coverage</p><h2>Built for the Cloudflare Developer Platform.</h2></div>
        <div className="toolkit-grid">
          <article><span>Workers</span><h3>Application discovery</h3><p>Starts from Workers, discovers bindings, routes, domains, service references, and source relationships.</p></article>
          <article><span>D1</span><h3>Database posture</h3><p>Reviews table shape, indexes, storage, query activity, and data modeling recommendations.</p></article>
          <article><span>KV</span><h3>Namespace review</h3><p>Samples keys, TTLs, metadata usage, shared namespace coupling, and binding relationships.</p></article>
          <article><span>Durable Objects</span><h3>Stateful workloads</h3><p>Maps namespaces, classes, bindings, storage limits, requests, and CPU metrics when available.</p></article>
          <article><span>Workers AI</span><h3>AI bindings</h3><p>Shows AI bindings at the application level and focuses on Workers AI neuron and cost utilization.</p></article>
          <article><span>Source code</span><h3>Agentic review</h3><p>Uses Wrangler config first, then lets the model request files and best-practice guidance before producing findings.</p></article>
        </div>
      </div>

      <div className="landing-section assurance-section">
        <div><p className="eyebrow">Designed for operators</p><h2>Useful for reviews, handoffs, migrations, and production hardening.</h2></div>
        <div className="assurance-list">
          <p><strong>Evidence first.</strong> Findings include resource names, API evidence, source paths, and affected applications.</p>
          <p><strong>Account aware.</strong> Recommendations are scoped to the connected Cloudflare account and preserved across audit history.</p>
          <p><strong>Source optional.</strong> Account audits work without code, and source uploads deepen the recommendations when available.</p>
        </div>
      </div>

      <div className="landing-cta">
        <p className="eyebrow">Start now</p>
        <h2>See what your Cloudflare account is really running.</h2>
        <p>Connect Cloudflare Dash, run your first account audit, and upload source for application-specific recommendations.</p>
        <div className="actions"><a className="primary" href="/api/oauth/start">Log in with Cloudflare Dash</a><Link className="secondary" to="/checks">Review audit checks</Link></div>
      </div>
    </section>
  );
}

export function Login() {
  const error = new URLSearchParams(location.search).get("error");
  return (
    <section>
      <div className="section-heading">
        <h1>Connect Cloudflare</h1>
        <p>Log in with your Cloudflare Dash account. Reports are organized by Cloudflare account, so anyone who logs in with access to that account can view its previous audits.</p>
      </div>
      {error ? <p className="error">Connection failed: {error}</p> : null}
      <div className="card narrow"><a className="primary" href="/api/oauth/start">Log in with Cloudflare Dash</a></div>
    </section>
  );
}

export function LegacyHomeLink() {
  return <Link to="/" />;
}
