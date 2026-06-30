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
      <div className="front-nav"><div className="cf-logo">☁</div><strong>DashDoctor</strong><a href="/api/oauth/start">Log in</a></div>
      <div className="front-hero">
        <p className="eyebrow">Developer Platform introspection</p>
        <h1>Inspect, understand, and improve every Cloudflare application.</h1>
        <p className="lede">DashDoctor connects to your Cloudflare account and reviews Workers, D1, KV, R2, Workflows, Durable Objects, Vectorize, AI, routes, bindings, limits, logs, usage, and application architecture.</p>
        <div className="actions"><a className="primary" href="/api/oauth/start">Log in with Cloudflare Dash</a><a className="secondary" href="#toolkit">Explore checks</a></div>
      </div>
      <div className="toolkit-grid" id="toolkit">
        <article><span>01</span><h2>Application graph</h2><p>Starts from Workers, discovers bindings, and maps D1, KV, Durable Objects, Vectorize, AI, Queues, Workflows, R2, routes, and domains into application views.</p></article>
        <article><span>02</span><h2>Limits and usage</h2><p>Tracks product limits from Cloudflare documentation and compares them with current usage, query volume, storage, errors, and observed traffic.</p></article>
        <article><span>03</span><h2>Data and storage checks</h2><p>Inspects D1 tables and indexes, flags slow queries, detects missing indexes, and reviews KV, Vectorize, and Durable Object usage patterns.</p></article>
        <article><span>04</span><h2>Recommendations</h2><p>Generates evidence-backed recommendations for security, performance, reliability, cost, deployment hygiene, observability, and maintainability.</p></article>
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
