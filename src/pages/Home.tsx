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
    <section className="hero-panel">
      <div>
        <p className="eyebrow">Cloudflare consumption and configuration intelligence</p>
        <h1>Understand your Cloudflare account, then improve it.</h1>
        <p className="lede">DashDoctor audits limits, security posture, anti-patterns, cost signals, and deployment quality across your Cloudflare configuration.</p>
        <div className="actions">
          <a className="primary" href="/api/oauth/start">Log in with Cloudflare Dash</a>
          <a className="secondary" href="/api/oauth/start">Connect account</a>
        </div>
      </div>
      <div className="score-card">
        <span>Audit focus</span>
        <strong>Limits, security, cost, deployment</strong>
        <p>Deterministic findings with evidence and remediation, designed to help end-users understand usage and make better Cloudflare decisions.</p>
      </div>
    </section>
  );
}

export function Login() {
  const error = new URLSearchParams(location.search).get("error");
  return (
    <section className="card narrow">
      <h1>Connect Cloudflare</h1>
      <p>Log in with your Cloudflare Dash account. Reports are organized by Cloudflare account, so anyone who logs in with access to that account can view its previous audits.</p>
      {error ? <p className="error">Connection failed: {error}</p> : null}
      <a className="primary" href="/api/oauth/start">Log in with Cloudflare Dash</a>
    </section>
  );
}

export function LegacyHomeLink() {
  return <Link to="/" />;
}
