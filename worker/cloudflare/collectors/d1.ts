import type { D1Analytics, D1DatabaseAnalysis, D1QueryInsight, D1Recommendation, D1TableAnalysis, DiscoveredApplication } from "../../types";
import { CloudflareGraphqlClient } from "../graphql-client";
import { CloudflareApiClient } from "../rest-client";

export async function collectD1Analyses(client: CloudflareApiClient, graphql: CloudflareGraphqlClient, accountId: string, applications: DiscoveredApplication[]) {
  const d1ById = new Map<string, { bindingNames: Set<string>; applicationNames: Set<string> }>();
  for (const application of applications) {
    for (const resource of application.resources.filter((item) => item.resourceType === "d1")) {
      const item = d1ById.get(resource.resourceId) ?? { bindingNames: new Set<string>(), applicationNames: new Set<string>() };
      if (resource.bindingName) item.bindingNames.add(resource.bindingName);
      item.applicationNames.add(application.name);
      d1ById.set(resource.resourceId, item);
    }
  }

  const analyses: D1DatabaseAnalysis[] = [];
  for (const [databaseId, usage] of d1ById) {
    analyses.push(await collectD1Analysis(client, graphql, accountId, databaseId, Array.from(usage.bindingNames), Array.from(usage.applicationNames)));
  }
  return analyses;
}

export function enrichD1ResourceNames(applications: DiscoveredApplication[], databases: D1DatabaseAnalysis[]) {
  for (const application of applications) {
    for (const resource of application.resources.filter((item) => item.resourceType === "d1")) {
      const database = databases.find((item) => item.id === resource.resourceId);
      if (database) resource.resourceName = database.name;
    }
    application.graph.nodes = application.graph.nodes.map((node) => {
      if (node.type !== "d1") return node;
      const databaseId = node.id.replace(/^d1:/, "");
      const database = databases.find((item) => item.id === databaseId);
      return database ? { ...node, label: database.name } : node;
    });
  }
}

async function collectD1Analysis(client: CloudflareApiClient, graphql: CloudflareGraphqlClient, accountId: string, databaseId: string, bindingNames: string[], applicationNames: string[]): Promise<D1DatabaseAnalysis> {
  const sizeLimitBytes = 10 * 1024 * 1024 * 1024;
  const notes: string[] = [];
  let name = databaseId;
  let sizeBytes: number | undefined;
  try {
    const metadata = (await client.get<Record<string, unknown>>(`/accounts/${accountId}/d1/database/${databaseId}`)).result;
    name = typeof metadata.name === "string" ? metadata.name : name;
    sizeBytes = numericMetadata(metadata, ["file_size", "size", "database_size", "database_size_bytes", "storage_bytes"]);
  } catch (error) {
    notes.push(messageFor(error, "D1 database metadata could not be read."));
  }

  let analytics: D1Analytics | undefined;
  try {
    analytics = await collectD1Analytics(graphql, accountId, databaseId);
  } catch (error) {
    notes.push(messageFor(error, "D1 GraphQL analytics could not be collected."));
  }

  try {
    const tableNames = await listD1Tables(client, accountId, databaseId);
    const tables: D1TableAnalysis[] = [];
    for (const tableName of tableNames) tables.push(await collectD1Table(client, accountId, databaseId, tableName));
    const recommendations = buildD1Recommendations({ id: databaseId, name, bindingNames, applicationNames, sizeBytes, sizeLimitBytes, analytics, tables });
    return { id: databaseId, name, bindingNames, applicationNames, sizeBytes, sizeLimitBytes, analytics, tables, recommendations, visibility: notes.length ? "partial" : "complete", notes };
  } catch (error) {
    console.error("D1 schema introspection failed", error);
    notes.push(messageFor(error, "D1 schema introspection failed."));
    return { id: databaseId, name, bindingNames, applicationNames, sizeBytes, sizeLimitBytes, analytics, tables: [], recommendations: analytics ? buildD1Recommendations({ id: databaseId, name, bindingNames, applicationNames, sizeBytes, sizeLimitBytes, analytics, tables: [] }) : [], visibility: "failed", notes };
  }
}

async function collectD1Analytics(graphql: CloudflareGraphqlClient, accountId: string, databaseId: string): Promise<D1Analytics> {
  const end = new Date();
  const start = new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
  const data = await graphql.query<D1AnalyticsResponse>(D1_ANALYTICS_QUERY, {
    accountTag: accountId,
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
    databaseId,
  });
  const account = data.viewer.accounts[0];
  const groups = account?.d1AnalyticsAdaptiveGroups ?? [];
  const totals = groups.reduce((acc, group) => {
    acc.readQueries += group.sum?.readQueries ?? 0;
    acc.writeQueries += group.sum?.writeQueries ?? 0;
    acc.rowsRead += group.sum?.rowsRead ?? 0;
    acc.rowsWritten += group.sum?.rowsWritten ?? 0;
    const avg = group.avg?.queryBatchTimeMs;
    if (typeof avg === "number") acc.avgSamples.push(avg);
    const p90 = group.quantiles?.queryBatchTimeMsP90;
    if (typeof p90 === "number") acc.p90Samples.push(p90);
    return acc;
  }, { readQueries: 0, writeQueries: 0, rowsRead: 0, rowsWritten: 0, avgSamples: [] as number[], p90Samples: [] as number[] });
  const topQueries = (account?.d1QueriesAdaptiveGroups ?? [])
    .map((group) => ({
      query: group.dimensions?.query ?? "unknown query",
      avgRowsRead: group.avg?.rowsRead,
      totalRowsRead: group.sum?.rowsRead,
      avgRowsWritten: group.avg?.rowsWritten,
      totalRowsWritten: group.sum?.rowsWritten,
      avgDurationMs: group.avg?.queryDurationMs,
      numberOfTimesRun: group.count,
    }))
    .sort((a, b) => (b.avgDurationMs ?? 0) - (a.avgDurationMs ?? 0))
    .slice(0, 3);
  return {
    readQueries: totals.readQueries,
    writeQueries: totals.writeQueries,
    rowsRead: totals.rowsRead,
    rowsWritten: totals.rowsWritten,
    avgQueryMs: average(totals.avgSamples),
    p90QueryMs: max(totals.p90Samples),
    topQueries,
    notes: [],
  };
}

async function listD1Tables(client: CloudflareApiClient, accountId: string, databaseId: string) {
  const rows = await d1Query<{ name?: string; type?: string }>(client, accountId, databaseId, "SELECT name, type FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\' ORDER BY name");
  return rows.map((row) => row.name).filter((name): name is string => typeof name === "string" && !isInternalD1Table(name));
}

async function collectD1Table(client: CloudflareApiClient, accountId: string, databaseId: string, tableName: string): Promise<D1TableAnalysis> {
  if (isInternalD1Table(tableName)) {
    return { name: tableName, columns: [], indexes: [], foreignKeys: [] };
  }
  const quoted = quoteSqlIdentifier(tableName);
  const literal = quoteSqlString(tableName);
  const columns = (await d1Query<{ name: string; type?: string; notnull?: number; pk?: number }>(client, accountId, databaseId, `SELECT name, type, "notnull", pk FROM pragma_table_info(${literal})`)).map((column) => {
    return {
      name: column.name,
      type: column.type,
      notNull: Boolean(column.notnull),
      primaryKey: Boolean(column.pk),
    };
  });
  const indexRows = await d1Query<{ name: string; unique?: number; origin?: string }>(client, accountId, databaseId, `SELECT name, "unique", origin FROM pragma_index_list(${literal})`);
  const indexes = [];
  for (const index of indexRows) {
    const indexInfo = await d1Query<{ name: string }>(client, accountId, databaseId, `SELECT name FROM pragma_index_info(${quoteSqlString(index.name)})`);
    indexes.push({ name: index.name, unique: Boolean(index.unique), columns: indexInfo.map((item) => item.name).filter(Boolean) });
  }
  const foreignKeys = (await d1Query<{ from: string; table: string; to?: string }>(client, accountId, databaseId, `SELECT "from", "table", "to" FROM pragma_foreign_key_list(${literal})`)).map((fk) => ({ from: fk.from, table: fk.table, to: fk.to }));
  let rowCount: number | undefined;
  try {
    const countRows = await d1Query<Record<string, number>>(client, accountId, databaseId, `SELECT COUNT(*) as count FROM ${quoted}`);
    rowCount = countRows[0]?.count;
  } catch {
    rowCount = undefined;
  }
  return { name: tableName, columns, indexes, foreignKeys, rowCount };
}

async function d1Query<T>(client: CloudflareApiClient, accountId: string, databaseId: string, sql: string) {
  const response = await client.post<Array<{ results?: T[] }> | { results?: T[] }>(`/accounts/${accountId}/d1/database/${databaseId}/query`, { sql });
  const result = response.result;
  if (Array.isArray(result)) return result.flatMap((item) => item.results ?? []);
  return result.results ?? [];
}

function buildD1Recommendations(database: Omit<D1DatabaseAnalysis, "recommendations" | "visibility" | "notes">): D1Recommendation[] {
  const recommendations: D1Recommendation[] = [];
  if (typeof database.sizeBytes === "number" && database.sizeBytes / database.sizeLimitBytes >= 0.8) {
    recommendations.push({ id: `${database.id}.size`, severity: "high", title: "D1 database is close to its storage limit", description: "The database is approaching the documented D1 maximum size.", evidence: { sizeBytes: database.sizeBytes, sizeLimitBytes: database.sizeLimitBytes }, recommendation: "Archive old data, delete unused rows, or shard the dataset before writes begin failing." });
  }
  for (const query of database.analytics?.topQueries ?? []) {
    if ((query.avgDurationMs ?? 0) >= 100 || (query.totalRowsRead ?? 0) >= 100_000 || (query.queryEfficiency ?? 1) < 0.1) {
      recommendations.push({ id: `${database.id}.slow_query.${hashQuery(query.query)}`, severity: (query.avgDurationMs ?? 0) >= 500 ? "high" : "medium", title: "Slow or inefficient D1 query detected", description: "D1 query insights show a query with high latency, high rows read, or low query efficiency.", evidence: { query: query.query, avgDurationMs: query.avgDurationMs, totalRowsRead: query.totalRowsRead, queryEfficiency: query.queryEfficiency, numberOfTimesRun: query.numberOfTimesRun }, recommendation: "Review the query plan and add targeted indexes or rewrite the query to reduce rows scanned and response time." });
    }
  }
  for (const table of database.tables) {
    const indexedColumns = new Set(table.indexes.flatMap((index) => index.columns));
    const hasPrimaryKey = table.columns.some((column) => column.primaryKey);
    const slowQueries = slowQueriesForTable(database, table.name);
    if (!hasPrimaryKey) {
      recommendations.push({ id: `${database.id}.${table.name}.primary_key`, severity: "medium", table: table.name, title: "Table has no primary key", description: "Tables without primary keys are harder to address efficiently and can make relationships ambiguous.", evidence: { table: table.name }, recommendation: "Add an explicit primary key column when possible." });
    }
    for (const column of table.columns) {
      if (column.primaryKey || indexedColumns.has(column.name)) continue;
      if (slowQueries.length && (isLikelyIndexedColumn(column.name) || table.foreignKeys.some((fk) => fk.from === column.name))) {
        recommendations.push({ id: `${database.id}.${table.name}.${column.name}.missing_index`, severity: "medium", table: table.name, title: `Column ${column.name} may need an index`, description: "A slow query references this table, and this column looks like a join, tenant, account, or timestamp lookup column but is not indexed.", evidence: { table: table.name, column: column.name, indexes: table.indexes.map((index) => index.name), slowQueries: slowQueries.map((query) => ({ query: query.query, avgDurationMs: query.avgDurationMs, numberOfTimesRun: query.numberOfTimesRun })).slice(0, 3) }, recommendation: `Review query patterns for ${table.name}.${column.name}. Add an index if this column is used in WHERE, JOIN, ORDER BY, or pagination clauses by the slow query.` });
      }
    }
    const secondaryIndexes = table.indexes.filter((index) => !index.name.startsWith("sqlite_autoindex"));
    if ((table.rowCount ?? 0) > 10_000 && secondaryIndexes.length === 0) {
      recommendations.push({ id: `${database.id}.${table.name}.large_no_indexes`, severity: "medium", table: table.name, title: "Large table has no secondary indexes", description: "Large tables without indexes can become slow as application traffic grows.", evidence: { table: table.name, rowCount: table.rowCount }, recommendation: "Inspect common read queries and add targeted indexes for filtering, joins, and ordering." });
    }
    if (secondaryIndexes.length > 8) {
      recommendations.push({ id: `${database.id}.${table.name}.many_indexes`, severity: "low", table: table.name, title: "Table has many indexes", description: "Every index increases write amplification and storage usage.", evidence: { table: table.name, indexes: secondaryIndexes.map((index) => index.name) }, recommendation: "Review whether every index is still used by production queries before adding more." });
    }
    if ((table.rowCount ?? 0) > 100_000 && !table.columns.some((column) => ["created_at", "updated_at", "deleted_at", "archived_at"].includes(column.name))) {
      recommendations.push({ id: `${database.id}.${table.name}.archive_strategy`, severity: "low", table: table.name, title: "Large table may need an archival strategy", description: "Large tables without lifecycle timestamp columns are harder to archive or compact safely.", evidence: { table: table.name, rowCount: table.rowCount }, recommendation: "Consider adding lifecycle timestamps and an archival/deletion policy for old data." });
    }
  }
  return recommendations;
}

const D1_ANALYTICS_QUERY = `
query D1AuditAnalytics($accountTag: string!, $start: Date, $end: Date, $databaseId: string) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date_geq: $start, date_leq: $end, databaseId: $databaseId }, orderBy: [date_DESC]) {
        sum { readQueries writeQueries rowsRead rowsWritten }
        avg { queryBatchTimeMs }
        quantiles { queryBatchTimeMsP90 }
        dimensions { date databaseId }
      }
      d1QueriesAdaptiveGroups(limit: 10, filter: { date_geq: $start, date_leq: $end, databaseId: $databaseId }, orderBy: [avg_queryDurationMs_DESC]) {
        count
        sum { rowsRead rowsWritten }
        avg { rowsRead rowsWritten queryDurationMs }
        dimensions { query databaseId }
      }
    }
  }
}`;

type D1AnalyticsResponse = {
  viewer: {
    accounts: Array<{
      d1AnalyticsAdaptiveGroups?: Array<{
        sum?: { readQueries?: number; writeQueries?: number; rowsRead?: number; rowsWritten?: number; };
        avg?: { queryBatchTimeMs?: number };
        quantiles?: { queryBatchTimeMsP90?: number };
      }>;
      d1QueriesAdaptiveGroups?: Array<{
        count?: number;
        sum?: { rowsRead?: number; rowsWritten?: number; };
        avg?: { rowsRead?: number; rowsWritten?: number; queryDurationMs?: number };
        dimensions?: { query?: string; databaseId?: string };
      }>;
    }>;
  };
};

function average(values: number[]) {
  if (!values.length) return undefined;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function max(values: number[]) {
  if (!values.length) return undefined;
  return Math.max(...values);
}

function hashQuery(query: string) {
  let hash = 0;
  for (let i = 0; i < query.length; i += 1) hash = ((hash << 5) - hash + query.charCodeAt(i)) | 0;
  return Math.abs(hash).toString(36);
}

function isLikelyIndexedColumn(name: string) {
  return name.endsWith("_id") || ["user_id", "account_id", "zone_id", "tenant_id", "created_at", "updated_at", "deleted_at", "status", "slug", "email"].includes(name);
}

function slowQueriesForTable(database: Omit<D1DatabaseAnalysis, "recommendations" | "visibility" | "notes">, tableName: string) {
  return (database.analytics?.topQueries ?? []).filter((query) => (query.avgDurationMs ?? 0) > 5 && queryMentionsTable(query, tableName));
}

function queryMentionsTable(query: D1QueryInsight, tableName: string) {
  const normalizedQuery = query.query.replace(/[`"[\]]/g, " ").replace(/\s+/g, " ").toLowerCase();
  const normalizedTable = tableName.replace(/[`"[\]]/g, " ").toLowerCase();
  const escapedTable = escapeRegExp(normalizedTable);
  return new RegExp(`\\b(from|join|update|into)\\s+${escapedTable}\\b`, "i").test(normalizedQuery);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isInternalD1Table(name: string) {
  return name.startsWith("_");
}

function quoteSqlIdentifier(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

function quoteSqlString(value: string) {
  return `'${value.replace(/'/g, "''")}'`;
}

function numericMetadata(metadata: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error ? `${fallback} ${error.message}` : fallback;
}
