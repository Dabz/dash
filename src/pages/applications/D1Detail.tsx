import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApplicationSideNav } from "../../components/ApplicationComponents";
import { EmptyState, StatusCard } from "../../components/LoadingStates";
import { Findings } from "../../components/ReportComponents";
import { usePrimaryAccount } from "../../hooks/usePrimaryAccount";
import { getApplication } from "../../lib/api";
import type { Application, AuditRun, D1DatabaseAnalysis, Finding } from "../../types";
import { formatNumber } from "../../utils/display";

export function D1DetailPage() {
  const { applicationId = "", databaseId = "" } = useParams();
  const primary = usePrimaryAccount();
  if (primary.loading) return <StatusCard title="Loading D1" />;
  if (!primary.account) return <EmptyState title="No Cloudflare account available" cta="Log in" href="/api/oauth/start" />;
  return <D1DetailForAccount accountId={primary.account.accountId} applicationId={applicationId} databaseId={databaseId} primary />;
}

export function AccountD1DetailPage() {
  const { accountId = "", applicationId = "", databaseId = "" } = useParams();
  return <D1DetailForAccount accountId={accountId} applicationId={applicationId} databaseId={databaseId} />;
}

function D1DetailForAccount({ accountId, applicationId, databaseId, primary = false }: { accountId: string; applicationId: string; databaseId: string; primary?: boolean }) {
  const [application, setApplication] = useState<Application>();
  const [audits, setAudits] = useState<AuditRun[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  useEffect(() => { getApplication(accountId, applicationId).then((data) => { setApplication(data.application); setAudits(data.audits); setFindings(data.findings.filter((finding) => finding.resourceType === "d1" && finding.resourceId === databaseId)); }); }, [accountId, applicationId, databaseId]);
  const latestD1 = audits.map((audit) => audit.summary?.d1Databases?.find((database) => database.id === databaseId)).find(Boolean);
  const resource = application?.resources.find((item) => item.resourceType === "d1" && item.resourceId === databaseId);
  if (!application) return <StatusCard title="Loading D1" />;
  if (!latestD1) return <EmptyState title="No D1 analysis yet" cta="Run audit" href={primary ? "/audits/new" : `/accounts/${accountId}/audits/new`} />;
  return (
    <section className="application-detail-layout">
      <ApplicationSideNav application={application} accountId={accountId} primary={primary} active={databaseId} />
      <div className="application-detail-main">
        <div className="section-heading split"><div><h1>{latestD1.name}</h1><p>D1 database used by {application.name}. Binding: {resource?.bindingName ?? latestD1.bindingNames.join(", ")}</p></div><Link className="secondary" to={primary ? `/applications/${application.id}` : `/accounts/${accountId}/applications/${application.id}`}>Application</Link></div>
        <D1Overview database={latestD1} />
        <D1QueryInsights database={latestD1} />
        <Findings findings={findings} applications={[application]} accountId={accountId} primary={primary} />
        <D1Tables database={latestD1} />
      </div>
    </section>
  );
}

function D1Overview({ database }: { database: D1DatabaseAnalysis }) {
  return <div className="metrics"><div className="metric"><span>Read queries</span><strong>{formatNumber(database.analytics?.readQueries ?? 0)}</strong></div><div className="metric"><span>Write queries</span><strong>{formatNumber(database.analytics?.writeQueries ?? 0)}</strong></div><div className="metric"><span>P90 latency</span><strong>{database.analytics?.p90QueryMs === undefined ? "--" : `${database.analytics.p90QueryMs.toFixed(1)}ms`}</strong></div><div className="metric"><span>Recommendations</span><strong>{database.recommendations.length}</strong></div></div>;
}

function D1QueryInsights({ database }: { database: D1DatabaseAnalysis }) {
  const queries = database.analytics?.topQueries ?? [];
  if (!queries.length && database.analytics?.readQueries === undefined && database.analytics?.writeQueries === undefined) return null;
  return <div className="card d1-insights"><div className="split"><div><h2>Query insights</h2><p>Top queries and bottlenecks from D1 GraphQL analytics.</p></div><span>{database.analytics?.avgQueryMs === undefined ? "avg --" : `avg ${database.analytics.avgQueryMs.toFixed(1)}ms`}</span></div><div className="metrics mini"><div className="metric"><span>Rows read</span><strong>{formatNumber(database.analytics?.rowsRead ?? 0)}</strong></div><div className="metric"><span>Rows written</span><strong>{formatNumber(database.analytics?.rowsWritten ?? 0)}</strong></div><div className="metric"><span>Avg latency</span><strong>{database.analytics?.avgQueryMs === undefined ? "--" : `${database.analytics.avgQueryMs.toFixed(1)}ms`}</strong></div><div className="metric"><span>Top queries</span><strong>{queries.length}</strong></div></div>{queries.length ? <div className="query-list">{queries.slice(0, 3).map((query, index) => <article key={`${query.query}-${index}`}><span>#{index + 1}</span><code>{query.query}</code><small>{query.avgDurationMs === undefined ? "latency --" : `${query.avgDurationMs.toFixed(1)}ms avg`} · {query.numberOfTimesRun ?? 0} runs · {query.totalRowsRead ?? 0} rows read</small></article>)}</div> : <p>No query insight rows were returned for this database.</p>}{database.analytics?.notes.map((note) => <p className="note" key={note}>{note}</p>)}</div>;
}

function D1Tables({ database }: { database: D1DatabaseAnalysis }) {
  return <div className="card d1-tables"><h2>Tables and indexes</h2>{database.notes.map((note) => <p className="note" key={note}>{note}</p>)}{database.tables.map((table) => <article key={table.name}><div className="split"><div><h3>{table.name}</h3><p>{table.rowCount === undefined ? "Row count unavailable" : `${formatNumber(table.rowCount)} rows`}</p></div><span>{table.indexes.length} indexes</span></div><div className="schema-grid"><div><strong>Columns</strong>{table.columns.map((column) => <small key={column.name}>{column.name}{column.primaryKey ? " primary key" : ""}{column.type ? ` · ${column.type}` : ""}</small>)}</div><div><strong>Indexes</strong>{table.indexes.length ? table.indexes.map((index) => <small key={index.name}>{index.name}: {index.columns.join(", ") || "unknown"}</small>) : <small>No secondary indexes</small>}</div></div></article>)}</div>;
}
