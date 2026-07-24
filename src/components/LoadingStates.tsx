import { Link } from "react-router";

export function StatusCard({ title }: { title: string }) {
  return (
    <section className="card narrow loading-card">
      <div className="cog-loader" aria-hidden="true">
        <svg viewBox="0 0 100 100" role="presentation">
          <path d="M56 10l4 9a33 33 0 0 1 7 3l9-4 8 8-4 9a33 33 0 0 1 3 7l9 4v12l-9 4a33 33 0 0 1-3 7l4 9-8 8-9-4a33 33 0 0 1-7 3l-4 9H44l-4-9a33 33 0 0 1-7-3l-9 4-8-8 4-9a33 33 0 0 1-3-7l-9-4V46l9-4a33 33 0 0 1 3-7l-4-9 8-8 9 4a33 33 0 0 1 7-3l4-9h12z" />
          <circle cx="50" cy="50" r="15" />
        </svg>
      </div>
      <h1>{title}</h1>
      <p>Reading the mountain weather...</p>
    </section>
  );
}

export function EmptyState({ title, cta, href }: { title: string; cta: string; href: string }) {
  return <section className="card narrow"><h1>{title}</h1><p>Connect an account to start understanding Cloudflare consumption and improvement opportunities.</p><a className="primary" href={href}>{cta}</a></section>;
}

export function FirstAuditPrompt({ accountName, href, compact = false }: { accountName?: string; href: string; compact?: boolean }) {
  const Heading = compact ? "h2" : "h1";
  return (
    <section className={`first-audit ${compact ? "compact" : "card"}`}>
      <div className="first-audit-copy">
        <p className="eyebrow">First audit</p>
        <Heading>No audit yet</Heading>
        <p>{accountName ? `${accountName} does not have an audit report yet.` : "This account does not have an audit report yet."} Start one to unlock the overview, limits, usage graphs, recommendations, and historical reports.</p>
        <div className="first-audit-actions"><Link className="primary" to={href}>Start first audit</Link><span>Creates a live report as modules complete.</span></div>
      </div>
      <div className="first-audit-preview" aria-hidden="true">
        <div className="first-audit-orbit"><strong>0</strong><span>reports</span></div>
        <div className="first-audit-pills"><span>Applications</span><span>Limits</span><span>Security</span><span>Recommendations</span></div>
      </div>
    </section>
  );
}
