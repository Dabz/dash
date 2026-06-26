import { createBrowserRouter, Link, Outlet, RouterProvider, useLocation, useNavigate, useParams } from "react-router";
import { useAgent } from "agents/react";
import { lazy, Suspense, useEffect, useState, useTransition } from "react";
import type { AccountConnection, AgentState, AuditRun, Finding, LimitCard, SessionResponse, UsageGraph } from "./types";
import { deleteAudit, disconnectAccount, getAccount, getAudit, getSession, listAccounts, listAudits, listFindings, logout, startAudit } from "./lib/api";

const LazyGraphCard = lazy(() => import("./components/GraphCard").then((module) => ({ default: module.GraphCard })));

function Layout() {
  const [session, setSession] = useState<SessionResponse>({ authenticated: false });
  const [account, setAccount] = useState<AccountConnection>();
  const routeLocation = useLocation();
  useEffect(() => {
    let active = true;
    getSession()
      .then(async (sessionData) => {
        if (!active) return;
        setSession(sessionData);
        if (sessionData.authenticated) {
          const accounts = await listAccounts();
          if (active) setAccount(accounts.accounts[0]);
        }
      })
      .catch(() => active && setSession({ authenticated: false }));
    return () => { active = false; };
  }, []);

  return (
    <div className="shell">
      <div className="atmosphere" aria-hidden="true"><span className="sun" /><span className="cloud cloud-a" /><span className="cloud cloud-b" /><span className="bird bird-a" /><span className="bird bird-b" /></div>
      {session.authenticated && account ? (
        <header className="topbar">
          <Link to="/" className="brand">{account.accountName}</Link>
          <nav>
            <Link to="/">Overview</Link>
            <Link to="/limits">Limits</Link>
            <Link to="/audits">Audits</Link>
            <button className="link-button" onClick={() => logout().then(() => location.assign("/"))}>Log out</button>
          </nav>
        </header>
      ) : null}
      <main>
        <div className="page-transition" key={routeLocation.pathname}>
          <Outlet context={session} />
        </div>
      </main>
    </div>
  );
}

function Home() {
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

function usePrimaryAccount() {
  const [session, setSession] = useState<SessionResponse>();
  const [account, setAccount] = useState<AccountConnection>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    getSession()
      .then(async (sessionData) => {
        if (!active) return;
        setSession(sessionData);
        if (!sessionData.authenticated) return;
        const accounts = await listAccounts();
        if (active) setAccount(accounts.accounts[0]);
      })
      .catch(() => active && setSession({ authenticated: false }))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);
  return { session, account, loading };
}

function Login() {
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

function Accounts() {
  const [accounts, setAccounts] = useState<AccountConnection[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    listAccounts().then((data) => setAccounts(data.accounts)).finally(() => setLoading(false));
  }, []);
  if (loading) return <StatusCard title="Loading accounts" />;
  if (!accounts.length) return <EmptyState title="No connected accounts" cta="Connect Cloudflare" href="/api/oauth/start" />;
  return (
    <section>
      <div className="section-heading"><h1>Connected accounts</h1><p>Select an account to inspect usage, risks, and recommendations.</p></div>
      <div className="grid cards">
        {accounts.map((account) => (
          <Link className="card account-card" key={account.accountId} to={`/accounts/${account.accountId}`}>
            <span>Cloudflare account</span>
            <strong>{account.accountName}</strong>
            <small>{account.scopes.length} granted scopes</small>
          </Link>
        ))}
      </div>
    </section>
  );
}

function AccountOverview() {
  const { accountId = "" } = useParams();
  return <AccountOverviewForAccount accountId={accountId} />;
}

function AccountOverviewForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [account, setAccount] = useState<AccountConnection>();
  const [audits, setAudits] = useState<AuditRun[]>([]);
  useEffect(() => {
    Promise.all([getAccount(accountId), listAudits(accountId)]).then(([accountData, auditData]) => {
      setAccount(accountData.account);
      setAudits(auditData.audits);
    });
  }, [accountId]);
  const latest = audits[0];
  if (!latest) return <FirstAuditPrompt accountName={account?.accountName} href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} />;
  return (
    <section>
      <div className="section-heading split">
        <div><h1>{account?.accountName ?? "Account"}</h1><p>Review consumption, security, cost, deployment, and product limit signals.</p></div>
        <div className="actions compact"><Link className="secondary" to={primary ? "/limits" : `/accounts/${accountId}/limits`}>Limits</Link><Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Start audit</Link></div>
      </div>
      <Metrics audit={latest} />
      {latest?.summary?.usageGraphs ? <UsageGraphs graphs={latest.summary.usageGraphs.slice(0, 4)} /> : null}
      <div className="card">
        <h2>Recent audits</h2>
        {audits.map((audit) => <AuditRow key={audit.id} audit={audit} accountId={accountId} primary={primary} />)}
      </div>
    </section>
  );
}

function NewAudit() {
  const { accountId = "" } = useParams();
  return <NewAuditForAccount accountId={accountId} />;
}

function PrimaryNewAudit() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading account" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <NewAuditForAccount accountId={primary.account.accountId} primary />;
}

function NewAuditForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [session, setSession] = useState<SessionResponse>();
  const [pending, startTransition] = useTransition();
  const navigate = useNavigate();
  useEffect(() => { getSession().then(setSession); }, []);
  return (
    <section className="card narrow">
      <h1>Start account audit</h1>
      <p>The workflow will inspect limits, anti-patterns, security, costs, and deployment opportunities. Results appear as modules complete.</p>
      <button className="primary" disabled={!session?.csrfToken || pending} onClick={() => {
        const csrfToken = session?.csrfToken;
        if (!csrfToken) return;
        startTransition(() => {
          startAudit(accountId, csrfToken).then((result) => navigate(primary ? `/audits/${result.runId}` : `/accounts/${accountId}/audits/${result.runId}`));
        });
      }}>{pending ? "Starting..." : "Start audit workflow"}</button>
    </section>
  );
}

function AuditDetail() {
  const { accountId = "", runId = "" } = useParams();
  return <AuditDetailForAccount accountId={accountId} runId={runId} />;
}

function PrimaryAuditDetail() {
  const { runId = "" } = useParams();
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading account" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <AuditDetailForAccount accountId={primary.account.accountId} runId={runId} primary />;
}

function AuditDetailForAccount({ accountId, runId, primary = false }: { accountId: string; runId: string; primary?: boolean }) {
  const [session, setSession] = useState<SessionResponse>();
  const [audit, setAudit] = useState<AuditRun>();
  const [agentState, setAgentState] = useState<AgentState>();
  const navigate = useNavigate();
  useEffect(() => { getSession().then(setSession).catch(() => setSession({ authenticated: false })); }, []);
  useAgent<AgentState>({
    agent: "AuditSessionAgent",
    name: session?.userId ? auditSessionAgentName(session.userId, accountId) : `audit-session-pending-${accountId}`,
    onStateUpdate: setAgentState,
  });
  useEffect(() => {
    let active = true;
    const load = () => getAudit(accountId, runId).then((data) => active && setAudit(data.audit));
    load();
    const interval = window.setInterval(load, 2500);
    return () => { active = false; window.clearInterval(interval); };
  }, [accountId, runId]);
  if (!audit) return <StatusCard title="Loading audit" />;
  const status = agentState?.activeRunId === runId ? agentState.status : audit.status;
  const progress = Math.max(Number(audit.progressPercent ?? 0), agentState?.activeRunId === runId ? agentState.progressPercent : 0);
  const hasReportData = Boolean(
    audit.findings?.length
    || audit.summary?.findingsCount
    || audit.summary?.usageGraphs?.length
    || audit.summary?.limitCards?.length
    || audit.summary?.billing?.subscriptions.length
    || audit.summary?.bestPractices?.length,
  );
  const isRunningWithoutData = ["queued", "running"].includes(status) && !hasReportData;
  return (
    <section>
      <div className="section-heading split">
        <div><h1>Audit report</h1><p>{agentState?.message ?? `Current phase: ${audit.currentPhase}`}</p></div>
        <div className="actions compact">
          <a className="secondary" href={`/api/accounts/${accountId}/audits/${runId}/report.json`}>Download JSON</a>
          <button className="danger" disabled={!session?.csrfToken} onClick={() => {
            if (!session?.csrfToken || !confirm("Delete this audit report and all associated findings, modules, and stored artifacts?")) return;
            deleteAudit(accountId, runId, session.csrfToken).then(() => navigate(primary ? "/audits" : `/accounts/${accountId}`));
          }}>Delete audit</button>
        </div>
      </div>
      {isRunningWithoutData ? <RunningAuditProgress status={status} progress={progress} step={agentState?.message ?? audit.currentPhase} /> : null}
      {!isRunningWithoutData ? (
        <>
      <div className="card status-card">
        <span>Workflow status</span>
        <strong>{status === "completed" ? "Completed" : status}</strong>
        <p>{status === "completed" ? "The latest audit is complete and ready to explore." : "The audit is running. This report will update as new data is written."}</p>
      </div>
      <Metrics audit={audit} />
      <ActionPlan audit={audit} />
      <CategoryBreakdown audit={audit} />
      <BillingPanel audit={audit} />
      <BestPracticesPanel audit={audit} />
      <ErrorPanel audit={audit} />
      <UsageGraphs graphs={audit.summary?.usageGraphs ?? []} />
      <Findings findings={audit.findings ?? []} />
        </>
      ) : null}
    </section>
  );
}

function RunningAuditProgress({ status, progress, step }: { status: string; progress: number; step: string }) {
  return (
    <section className="card running-audit-card">
      <span>Audit in progress</span>
      <h1>{status === "queued" ? "Queued" : "Running"}</h1>
      <p>{step}</p>
      <div className="progress-meta"><strong>{Math.round(progress)}%</strong><small>{step}</small></div>
      <div className="progress audit-progress"><div style={{ width: `${Math.max(2, Math.min(100, progress))}%` }} /></div>
    </section>
  );
}

function auditSessionAgentName(userId: string, accountId: string) {
  return `audit-session-${safeName(userId)}-${safeName(accountId)}`;
}

function safeName(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "-");
}

function FindingsPage() {
  const { accountId = "" } = useParams();
  const [findings, setFindings] = useState<Finding[]>([]);
  useEffect(() => { listFindings(accountId).then((data) => setFindings(data.findings)); }, [accountId]);
  return <section><div className="section-heading"><h1>Findings</h1><p>Recurring recommendations across audit history.</p></div><Findings findings={findings} /></section>;
}

function LimitsPage() {
  const { accountId = "" } = useParams();
  return <LimitsForAccount accountId={accountId} />;
}

function PrimaryLimitsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading limits" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <LimitsForAccount accountId={primary.account.accountId} primary />;
}

function LimitsForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [audits, setAudits] = useState<AuditRun[]>([]);
  useEffect(() => { listAudits(accountId).then((data) => setAudits(data.audits)); }, [accountId]);
  const latest = audits[0];
  const limitCards = (latest?.summary?.limitCards ?? []).filter((card) => card.current > 0);
  const limitGraphs = visibleGraphs(latest?.summary?.usageGraphs ?? []).filter((graph) => graph.id.includes("worker") || graph.id.includes("dns") || graph.id.includes("error"));
  return (
    <section>
      <div className="section-heading split">
        <div><h1>Limits</h1><p>Track usage against product limits and derived operating thresholds from the latest audit.</p></div>
        <Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Refresh audit</Link>
      </div>
      {!latest ? <FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} /> : <LimitCards cards={limitCards} />}
      <UsageGraphs graphs={limitGraphs} />
    </section>
  );
}

function PrimaryAuditsPage() {
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading audits" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <AuditsForAccount accountId={primary.account.accountId} primary />;
}

function AuditsForAccount({ accountId, primary = false }: { accountId: string; primary?: boolean }) {
  const [audits, setAudits] = useState<AuditRun[]>([]);
  const [session, setSession] = useState<SessionResponse>();
  const reload = () => listAudits(accountId).then((data) => setAudits(data.audits));
  useEffect(() => { listAudits(accountId).then((data) => setAudits(data.audits)); }, [accountId]);
  useEffect(() => { getSession().then(setSession); }, []);
  return (
    <section>
      <div className="section-heading split">
        <div><h1>Audits</h1><p>All previous reports for the connected Cloudflare account.</p></div>
        <Link className="primary" to={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`}>Start audit</Link>
      </div>
      <div className="card">
        {!audits.length ? <FirstAuditPrompt href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} compact /> : audits.map((audit) => (
          <div className="audit-row-actions" key={audit.id}>
            <AuditRow audit={audit} accountId={accountId} primary={primary} />
            <button className="danger compact-button" disabled={!session?.csrfToken} onClick={() => {
              if (!session?.csrfToken || !confirm("Delete this audit and all associated information?")) return;
              deleteAudit(accountId, audit.id, session.csrfToken).then(reload);
            }}>Delete</button>
          </div>
        ))}
      </div>
    </section>
  );
}

function Settings() {
  const [session, setSession] = useState<SessionResponse>();
  const [accounts, setAccounts] = useState<AccountConnection[]>([]);
  useEffect(() => { getSession().then(setSession); listAccounts().then((data) => setAccounts(data.accounts)).catch(() => setAccounts([])); }, []);
  return (
    <section className="card">
      <h1>Settings</h1>
      <p>User: {session?.user?.name ?? session?.user?.email ?? session?.userId ?? "not signed in"}</p>
      <h2>Connected accounts</h2>
      {accounts.map((account) => <div className="settings-row" key={account.accountId}><span>{account.accountName}</span><button disabled={!session?.csrfToken} onClick={() => session?.csrfToken && disconnectAccount(account.accountId, session.csrfToken).then(() => location.reload())}>Disconnect</button></div>)}
    </section>
  );
}

function Metrics({ audit }: { audit?: AuditRun }) {
  const summary = audit?.summary;
  return (
    <div className="metrics">
      <div className="metric"><span>Health score</span><strong>{summary?.score ?? "--"}</strong></div>
      <div className="metric"><span>Findings</span><strong>{summary?.findingsCount ?? audit?.findings?.length ?? 0}</strong></div>
      <div className="metric"><span>Zones scanned</span><strong>{summary?.zonesScanned ?? "--"}</strong></div>
      <div className="metric"><span>Workers scanned</span><strong>{summary?.workersScanned ?? "--"}</strong></div>
    </div>
  );
}

function ActionPlan({ audit }: { audit?: AuditRun }) {
  const actions = audit?.summary?.topActions ?? [];
  if (!actions.length) return null;
  return (
    <div className="card action-plan">
      <div className="split"><div><h2>Mountain path</h2><p>Prioritized steps to improve this Cloudflare account first.</p></div><span>{actions.length} actions</span></div>
      <div className="action-list">
        {actions.map((action, index) => (
          <article className="action-item" key={`${action.title}-${action.resourceName}`}>
            <b>{index + 1}</b>
            <div><span className={`badge ${action.severity}`}>{action.severity}</span><h3>{action.title}</h3><p>{action.resourceName} · {action.category}</p><p>{action.recommendation}</p></div>
          </article>
        ))}
      </div>
    </div>
  );
}

function CategoryBreakdown({ audit }: { audit?: AuditRun }) {
  const categories = Object.entries(audit?.summary?.byCategory ?? {});
  if (!categories.length) return null;
  const max = Math.max(1, ...categories.map(([, value]) => value));
  return (
    <div className="card">
      <h2>Finding terrain</h2>
      <p>Where recommendations are concentrated across the audit categories.</p>
      <div className="terrain-bars">
        {categories.map(([category, value]) => <div key={category}><span>{category}</span><i style={{ width: `${(value / max) * 100}%` }} /><strong>{value}</strong></div>)}
      </div>
    </div>
  );
}

function BillingPanel({ audit }: { audit?: AuditRun }) {
  const billing = audit?.summary?.billing;
  if (!billing || (!billing.subscriptions.length && !billing.totals.length)) return null;
  return (
    <div className="card billing-panel">
      <div className="split"><div><h2>Billing</h2><p>Subscriptions visible to the connected Cloudflare account.</p></div><span>{billing.source}</span></div>
      {billing.totals.length ? <div className="metrics mini">{billing.totals.map((total) => <div className="metric" key={`${total.label}-${total.currency}`}><span>{total.label}</span><strong>{formatMoney(total.amount, total.currency)}</strong></div>)}</div> : null}
      <div className="subscription-list">
        {billing.subscriptions.map((subscription) => <article key={subscription.id}><strong>{subscription.product}</strong><span>{subscription.status ?? "unknown"}</span><small>{subscription.amount && subscription.currency ? formatMoney(subscription.amount, subscription.currency) : "amount unavailable"}{subscription.frequency ? ` · ${subscription.frequency}` : ""}</small></article>)}
      </div>
      {billing.notes.map((note) => <p className="note" key={note}>{note}</p>)}
    </div>
  );
}

function BestPracticesPanel({ audit }: { audit?: AuditRun }) {
  const checks = audit?.summary?.bestPractices ?? [];
  const visible = checks.filter((check) => check.status !== "not_applicable");
  if (!visible.length) return null;
  const warnings = visible.filter((check) => check.status === "warning" || check.status === "failed");
  return (
    <div className="card best-practices-panel">
      <div className="split"><div><h2>Cloudflare best practices</h2><p>Checks informed by Cloudflare skills for Workers, security, observability, storage, and performance.</p></div><span>{warnings.length} to review</span></div>
      <div className="best-practice-list">
        {visible.map((check) => <article className={check.status} key={check.id}><span>{check.status}</span><div><strong>{check.title}</strong><p>{check.resourceName} · {check.category}</p><p>{check.recommendation}</p></div></article>)}
      </div>
    </div>
  );
}

function ErrorPanel({ audit }: { audit?: AuditRun }) {
  const analytics = audit?.summary?.errorAnalytics;
  if (!analytics || (analytics.totalRequests === 0 && analytics.errorRequests === 0 && analytics.logErrorEntries === 0 && analytics.byStatus.length === 0)) return null;
  return (
    <div className="card error-panel">
      <div className="split">
        <div><h2>Error rate and log entries</h2><p>Based on HTTP analytics error entries, augmented with account audit-log checks when available.</p></div>
        <strong>{(analytics.errorRate * 100).toFixed(2)}%</strong>
      </div>
      <div className="metrics mini">
        <div className="metric"><span>Total requests</span><strong>{formatNumber(analytics.totalRequests)}</strong></div>
        <div className="metric"><span>Error entries</span><strong>{formatNumber(analytics.errorRequests)}</strong></div>
        <div className="metric"><span>Log error entries</span><strong>{formatNumber(analytics.logErrorEntries)}</strong></div>
        <div className="metric"><span>Source</span><strong className="small-value">{analytics.source}</strong></div>
      </div>
      {analytics.byStatus.length ? <CompactBars points={analytics.byStatus.slice(0, 8).map((item) => ({ label: item.status, value: item.count }))} unit="requests" /> : null}
      {analytics.notes.map((note) => <p className="note" key={note}>{note}</p>)}
    </div>
  );
}

function UsageGraphs({ graphs }: { graphs: UsageGraph[] }) {
  const filtered = visibleGraphs(graphs);
  if (!filtered.length) return null;
  return (
    <div className="graph-grid">
      {filtered.map((graph) => <Suspense fallback={<div className="card graph-card"><p>Loading graph...</p></div>} key={graph.id}><LazyGraphCard graph={graph} /></Suspense>)}
    </div>
  );
}

function LimitCards({ cards }: { cards: LimitCard[] }) {
  if (!cards.length) return null;
  return (
    <div className="limit-grid">
      {cards.map((card) => {
        const pct = card.limit > 0 ? Math.min(100, (card.current / card.limit) * 100) : 0;
        return (
          <article className="card limit-card" key={card.id}>
            <span>{card.product}</span>
            <h2>{card.label}</h2>
            <strong>{formatNumber(card.current)} / {formatNumber(card.limit)} {card.unit}</strong>
            <div className="progress limit"><div style={{ width: `${pct}%` }} /></div>
            <p>{pct.toFixed(1)}% used. Source: {card.source}.</p>
            {card.docsUrl ? <a href={card.docsUrl} target="_blank">Limit documentation</a> : null}
          </article>
        );
      })}
    </div>
  );
}

function CompactBars({ points, unit }: { points: Array<{ label: string; value: number }>; unit: string }) {
  const visiblePoints = points.filter((point) => point.value > 0);
  if (!visiblePoints.length) return null;
  const max = Math.max(1, ...visiblePoints.map((point) => point.value));
  return (
    <div className="compact-bars">
      {visiblePoints.map((point) => <div className="compact-bar" key={point.label}><span>{point.label}</span><div><i style={{ width: `${(point.value / max) * 100}%` }} /></div><strong>{formatNumber(point.value)} {unit}</strong></div>)}
    </div>
  );
}

function visibleGraphs(graphs: UsageGraph[]) {
  return graphs.filter((graph) => graph.series.some((series) => series.points.some((point) => point.value > 0)));
}

function formatNumber(value: number) {
  return Intl.NumberFormat("en", { notation: value >= 1000000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

function formatMoney(value: number, currency: string) {
  return Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
}

function Findings({ findings }: { findings: Finding[] }) {
  const [severity, setSeverity] = useState("all");
  const filtered = severity === "all" ? findings : findings.filter((finding) => finding.severity === severity);
  return (
    <div className="card">
      <div className="split"><h2>Recommendations</h2><select value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="info">Info</option></select></div>
      {!filtered.length ? <p>No findings for this filter.</p> : filtered.map((finding) => <article className="finding" key={finding.id}><span className={`badge ${finding.severity}`}>{finding.severity}</span><h3>{finding.title}</h3><p>{finding.description}</p><p><strong>Resource:</strong> {finding.resourceName} ({finding.resourceType})</p><p><strong>Recommendation:</strong> {finding.recommendation}</p>{finding.docsUrl ? <a href={finding.docsUrl} target="_blank">Cloudflare docs</a> : null}</article>)}
    </div>
  );
}

function AuditRow({ audit, accountId, primary = false }: { audit: AuditRun; accountId: string; primary?: boolean }) {
  return <Link className="audit-row" to={primary ? `/audits/${audit.id}` : `/accounts/${accountId}/audits/${audit.id}`}><span>{audit.status}</span><strong>{audit.currentPhase}</strong><small>{audit.createdAt}</small></Link>;
}

function EmptyState({ title, cta, href }: { title: string; cta: string; href: string }) {
  return <section className="card narrow"><h1>{title}</h1><p>Connect an account to start understanding Cloudflare consumption and improvement opportunities.</p><a className="primary" href={href}>{cta}</a></section>;
}

function FirstAuditPrompt({ accountName, href, compact = false }: { accountName?: string; href: string; compact?: boolean }) {
  return (
    <section className={`card first-audit ${compact ? "compact" : ""}`}>
      <span>First climb</span>
      <h1>No audit yet</h1>
      <p>{accountName ? `${accountName} does not have an audit report yet.` : "This account does not have an audit report yet."} Start one to unlock the overview, limits, usage graphs, recommendations, and historical reports.</p>
      <div className="actions"><Link className="primary" to={href}>Start first audit</Link></div>
    </section>
  );
}

function StatusCard({ title }: { title: string }) {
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

const router = createBrowserRouter([
  { path: "/", element: <Layout />, children: [
    { index: true, element: <Home /> },
    { path: "limits", element: <PrimaryLimitsPage /> },
    { path: "audits", element: <PrimaryAuditsPage /> },
    { path: "audits/new", element: <PrimaryNewAudit /> },
    { path: "audits/:runId", element: <PrimaryAuditDetail /> },
    { path: "login", element: <Login /> },
    { path: "accounts", element: <Accounts /> },
    { path: "accounts/:accountId", element: <AccountOverview /> },
    { path: "accounts/:accountId/limits", element: <LimitsPage /> },
    { path: "accounts/:accountId/audits/new", element: <NewAudit /> },
    { path: "accounts/:accountId/audits/:runId", element: <AuditDetail /> },
    { path: "accounts/:accountId/findings", element: <FindingsPage /> },
    { path: "settings", element: <Settings /> },
  ]},
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
