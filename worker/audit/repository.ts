import type { AppEnv, AuditFinding, AuditStatus, DiscoveredApplication, ModuleStatus } from "../types";
import { newId, nowIso } from "../lib/ids";
import { prepareSourceFilesForReview } from "../source-audit/chunking";

type AuditRunRow = {
  id: string;
  accountId: string;
  workflowInstanceId?: string;
  status: string;
  currentPhase: string;
  progressPercent: number;
  startedAt?: string;
  completedAt?: string;
  failedAt?: string;
  errorMessage?: string;
  summaryJson?: string;
  createdAt: string;
};

type ApplicationRow = {
  id: string;
  cloudflareAccountId: string;
  name: string;
  primaryWorkerName: string;
  graphJson: string;
  discoveryConfidence: "confirmed" | "inferred" | "manual";
  firstSeenAt: string;
  lastSeenAt: string;
};

type ApplicationResourceRow = {
  id: string;
  applicationId: string;
  resourceType: string;
  resourceId: string;
  resourceName: string;
  bindingName?: string;
  relationshipConfidence: "confirmed" | "inferred" | "manual";
  discoveredBy: string;
  metadataJson: string;
  firstSeenAt: string;
  lastSeenAt: string;
};

export async function createAuditRun(env: AppEnv, input: { userId: string; connectionId: string; accountId: string }) {
  const id = newId("run");
  const now = nowIso();
  await env.DB.prepare(
    "INSERT INTO audit_runs (id, user_id, connection_id, cloudflare_account_id, status, current_phase, progress_percent, summary_json, created_at, updated_at) VALUES (?, ?, ?, ?, 'queued', 'queued', 0, '{}', ?, ?)",
  ).bind(id, input.userId, input.connectionId, input.accountId, now, now).run();
  return id;
}

export async function setWorkflowInstance(env: AppEnv, runId: string, workflowInstanceId: string) {
  await env.DB.prepare("UPDATE audit_runs SET workflow_instance_id = ?, updated_at = ? WHERE id = ?")
    .bind(workflowInstanceId, nowIso(), runId)
    .run();
}

export async function updateRun(env: AppEnv, runId: string, status: AuditStatus, phase: string, progress: number, error?: string) {
  const now = nowIso();
  await env.DB.prepare(
    `UPDATE audit_runs SET status = ?, current_phase = ?, progress_percent = ?, error_message = ?, updated_at = ?,
      started_at = COALESCE(started_at, CASE WHEN ? = 'running' THEN ? ELSE started_at END),
      completed_at = CASE WHEN ? = 'completed' THEN ? ELSE completed_at END,
      failed_at = CASE WHEN ? = 'failed' THEN ? ELSE failed_at END
     WHERE id = ?`,
  ).bind(status, phase, progress, error ?? null, now, status, now, status, now, status, now, runId).run();
}

export async function upsertModule(env: AppEnv, runId: string, moduleKey: string, status: ModuleStatus, progress: number, stats: Record<string, unknown> = {}, error?: string) {
  const id = newId("mod");
  const now = nowIso();
  await env.DB.prepare(
    `INSERT INTO audit_modules (id, audit_run_id, module_key, status, progress_percent, started_at, completed_at, error_message, stats_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(audit_run_id, module_key) DO UPDATE SET
       status = excluded.status,
       progress_percent = excluded.progress_percent,
       completed_at = excluded.completed_at,
       error_message = excluded.error_message,
       stats_json = excluded.stats_json`,
  )
    .bind(id, runId, moduleKey, status, progress, now, ["complete", "partial", "failed", "not_authorized", "not_applicable"].includes(status) ? now : null, error ?? null, JSON.stringify(stats))
    .run();
}

export async function replaceFindings(env: AppEnv, runId: string, findings: AuditFinding[]) {
  await env.DB.prepare("DELETE FROM findings WHERE audit_run_id = ?").bind(runId).run();
  for (const finding of findings) {
    await env.DB.prepare(
      `INSERT INTO findings (id, audit_run_id, module_key, category, severity, confidence, resource_type, resource_id, resource_name, title, description, evidence_json, recommendation, docs_url, fingerprint, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        finding.id,
        finding.auditRunId,
        finding.moduleKey,
        finding.category,
        finding.severity,
        finding.confidence,
        finding.resourceType,
        finding.resourceId,
        finding.resourceName,
        finding.title,
        finding.description,
        JSON.stringify(finding.evidence),
        finding.recommendation,
        finding.docsUrl ?? null,
        finding.fingerprint,
        finding.createdAt,
      )
      .run();
  }
}

export async function writeSummary(env: AppEnv, runId: string, summary: Record<string, unknown>) {
  await env.DB.prepare("UPDATE audit_runs SET summary_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(summary), nowIso(), runId).run();
}

export async function persistApplications(env: AppEnv, accountId: string, applications: DiscoveredApplication[]) {
  const now = nowIso();
  const persisted: DiscoveredApplication[] = [];
  for (const application of applications) {
    const existing = await env.DB.prepare("SELECT id, first_seen_at as firstSeenAt FROM applications WHERE cloudflare_account_id = ? AND primary_worker_name = ?")
      .bind(accountId, application.primaryWorkerName)
      .first<{ id: string; firstSeenAt: string }>();
    const applicationId = existing?.id ?? newId("app");
    if (existing) {
      await env.DB.prepare(
        "UPDATE applications SET name = ?, graph_json = ?, discovery_confidence = ?, last_seen_at = ?, updated_at = ? WHERE id = ?",
      ).bind(application.name, JSON.stringify(application.graph), application.discoveryConfidence, now, now, applicationId).run();
    } else {
      await env.DB.prepare(
        "INSERT INTO applications (id, cloudflare_account_id, name, primary_worker_name, graph_json, discovery_confidence, manual_override_json, first_seen_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?)",
      ).bind(applicationId, accountId, application.name, application.primaryWorkerName, JSON.stringify(application.graph), application.discoveryConfidence, now, now, now, now).run();
    }

    await env.DB.prepare("DELETE FROM application_resources WHERE application_id = ?").bind(applicationId).run();

    for (const resource of application.resources) {
      await env.DB.prepare(
        "INSERT INTO application_resources (id, application_id, resource_type, resource_id, resource_name, binding_name, relationship_confidence, discovered_by, metadata_json, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(
        newId("res"),
        applicationId,
        resource.resourceType,
        resource.resourceId,
        resource.resourceName,
        resource.bindingName ?? "",
        resource.relationshipConfidence,
        resource.discoveredBy,
        JSON.stringify(resource.metadata),
        now,
        now,
      ).run();
    }
    persisted.push({ ...application, id: applicationId });
  }
  return persisted;
}

export async function createManualApplication(env: AppEnv, accountId: string, name: string) {
  const trimmed = name.trim();
  const existing = await env.DB.prepare("SELECT id FROM applications WHERE cloudflare_account_id = ? AND (LOWER(name) = LOWER(?) OR LOWER(primary_worker_name) = LOWER(?))")
    .bind(accountId, trimmed, trimmed)
    .first<{ id: string }>();
  if (existing) return null;

  const id = newId("app");
  const now = nowIso();
  const graph = { nodes: [{ id: `application:${id}`, label: trimmed, type: "application" }], edges: [] };
  await env.DB.prepare(
    "INSERT INTO applications (id, cloudflare_account_id, name, primary_worker_name, graph_json, discovery_confidence, manual_override_json, first_seen_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?)",
  ).bind(id, accountId, trimmed, trimmed, JSON.stringify(graph), JSON.stringify({ createdBy: "source_upload" }), now, now, now, now).run();
  return getApplication(env, accountId, id);
}

export async function listApplications(env: AppEnv, accountId: string) {
  const rows = await env.DB.prepare(
    "SELECT id, cloudflare_account_id as cloudflareAccountId, name, primary_worker_name as primaryWorkerName, graph_json as graphJson, discovery_confidence as discoveryConfidence, first_seen_at as firstSeenAt, last_seen_at as lastSeenAt FROM applications WHERE cloudflare_account_id = ? ORDER BY updated_at DESC",
  ).bind(accountId).all<ApplicationRow>();
  return Promise.all(rows.results.map((row) => hydrateApplication(env, row)));
}

export async function getApplication(env: AppEnv, accountId: string, applicationId: string) {
  const row = await env.DB.prepare(
    "SELECT id, cloudflare_account_id as cloudflareAccountId, name, primary_worker_name as primaryWorkerName, graph_json as graphJson, discovery_confidence as discoveryConfidence, first_seen_at as firstSeenAt, last_seen_at as lastSeenAt FROM applications WHERE cloudflare_account_id = ? AND id = ?",
  ).bind(accountId, applicationId).first<ApplicationRow>();
  return row ? hydrateApplication(env, row) : null;
}

export async function deleteManualApplication(env: AppEnv, accountId: string, applicationId: string) {
  const application = await env.DB.prepare("SELECT id, discovery_confidence as discoveryConfidence, manual_override_json as manualOverrideJson FROM applications WHERE cloudflare_account_id = ? AND id = ?")
    .bind(accountId, applicationId)
    .first<{ id: string; discoveryConfidence: string; manualOverrideJson: string }>();
  if (!application) return "not_found" as const;
  if (application.discoveryConfidence !== "manual") return "not_manual" as const;
  const manualOverride = safeParseJson<{ createdBy?: string }>(application.manualOverrideJson) ?? {};
  if (manualOverride.createdBy !== "source_upload") return "not_manual" as const;

  const sourceUploads = await env.DB.prepare("SELECT r2_key as r2Key FROM application_source_uploads WHERE cloudflare_account_id = ? AND application_id = ? AND r2_key IS NOT NULL")
    .bind(accountId, applicationId)
    .all<{ r2Key: string }>();
  const workerSourceSnapshots = await env.DB.prepare("SELECT r2_key as r2Key FROM worker_source_snapshots WHERE cloudflare_account_id = ? AND application_id = ? AND r2_key IS NOT NULL")
    .bind(accountId, applicationId)
    .all<{ r2Key: string }>();
  await Promise.all([...sourceUploads.results, ...workerSourceSnapshots.results].map((artifact) => env.AUDIT_ARTIFACTS.delete(artifact.r2Key)));

  await env.DB.batch([
    env.DB.prepare("DELETE FROM source_audit_findings WHERE application_id = ?").bind(applicationId),
    env.DB.prepare("DELETE FROM application_source_uploads WHERE cloudflare_account_id = ? AND application_id = ?").bind(accountId, applicationId),
    env.DB.prepare("DELETE FROM worker_source_snapshots WHERE cloudflare_account_id = ? AND application_id = ?").bind(accountId, applicationId),
    env.DB.prepare("DELETE FROM findings WHERE resource_type = 'source_code' AND resource_id = ? AND audit_run_id IN (SELECT id FROM audit_runs WHERE cloudflare_account_id = ?)").bind(applicationId, accountId),
    env.DB.prepare("DELETE FROM finding_states WHERE cloudflare_account_id = ? AND application_id = ?").bind(accountId, applicationId),
    env.DB.prepare("DELETE FROM application_resources WHERE application_id = ?").bind(applicationId),
    env.DB.prepare("DELETE FROM applications WHERE cloudflare_account_id = ? AND id = ?").bind(accountId, applicationId),
  ]);
  return "deleted" as const;
}

export async function listProductInstances(env: AppEnv, accountId: string, resourceType: string) {
  const latestSummary = resourceType === "d1" ? await latestAuditSummary(env, accountId) : undefined;
  const d1ById = new Map((latestSummary?.d1Databases ?? []).map((database) => [database.id, database]));
  const rows = await env.DB.prepare(
    `SELECT
       ar.id,
       ar.application_id as applicationId,
       ar.resource_type as resourceType,
       ar.resource_id as resourceId,
       ar.resource_name as resourceName,
       ar.binding_name as bindingName,
       ar.relationship_confidence as relationshipConfidence,
       ar.discovered_by as discoveredBy,
       ar.metadata_json as metadataJson,
       ar.first_seen_at as firstSeenAt,
       ar.last_seen_at as lastSeenAt,
       a.name as applicationName,
       a.primary_worker_name as primaryWorkerName
     FROM application_resources ar
     JOIN applications a ON a.id = ar.application_id
     WHERE a.cloudflare_account_id = ? AND ar.resource_type = ?
     ORDER BY ar.resource_name, a.name`,
  ).bind(accountId, resourceType).all<ApplicationResourceRow & { applicationName: string; primaryWorkerName: string }>();
  return rows.results.map((resource) => {
    const d1 = d1ById.get(resource.resourceId);
    const metadata = JSON.parse(resource.metadataJson || "{}") as Record<string, unknown>;
    return {
      id: resource.id,
      applicationId: resource.applicationId,
      applicationName: resource.applicationName,
      primaryWorkerName: resource.primaryWorkerName,
      resourceType: resource.resourceType,
      resourceId: resource.resourceId,
      resourceName: d1?.name ?? resource.resourceName,
      bindingName: resource.bindingName || undefined,
      relationshipConfidence: resource.relationshipConfidence,
      discoveredBy: resource.discoveredBy,
      metadata: d1 ? { ...metadata, tableCount: d1.tables.length, queryCount: (d1.analytics?.readQueries ?? 0) + (d1.analytics?.writeQueries ?? 0), sizeBytes: d1.sizeBytes } : metadata,
      firstSeenAt: resource.firstSeenAt,
      lastSeenAt: resource.lastSeenAt,
    };
  });
}

export async function listAIGatewayInstances(env: AppEnv, accountId: string) {
  const latestSummary = await latestAuditSummary(env, accountId);
  const now = nowIso();
  return (latestSummary.aiGateways ?? []).map((gateway) => ({
    id: gateway.id,
    resourceType: "ai_gateway",
    resourceId: gateway.id,
    resourceName: gateway.name,
    metadata: gateway,
    firstSeenAt: gateway.createdAt ?? now,
    lastSeenAt: gateway.updatedAt ?? gateway.createdAt ?? now,
  }));
}

async function latestAuditSummary(env: AppEnv, accountId: string) {
  const row = await env.DB.prepare(
    "SELECT summary_json as summaryJson FROM audit_runs WHERE cloudflare_account_id = ? ORDER BY created_at DESC LIMIT 1",
  ).bind(accountId).first<{ summaryJson?: string }>();
  return JSON.parse(row?.summaryJson ?? "{}") as { applications?: Array<{ id: string; name: string; primaryWorkerName: string; resources: Array<{ resourceType: string }> }>; aiGateways?: Array<{ id: string; name: string; createdAt?: string; updatedAt?: string }>; d1Databases?: Array<{ id: string; name: string; sizeBytes?: number; analytics?: { readQueries: number; writeQueries: number }; tables: unknown[] }> };
}

async function hydrateApplication(env: AppEnv, row: ApplicationRow) {
  const resources = await env.DB.prepare(
    "SELECT id, application_id as applicationId, resource_type as resourceType, resource_id as resourceId, resource_name as resourceName, binding_name as bindingName, relationship_confidence as relationshipConfidence, discovered_by as discoveredBy, metadata_json as metadataJson, first_seen_at as firstSeenAt, last_seen_at as lastSeenAt FROM application_resources WHERE application_id = ? ORDER BY resource_type, resource_name",
  ).bind(row.id).all<ApplicationResourceRow>();
  return {
    id: row.id,
    cloudflareAccountId: row.cloudflareAccountId,
    name: row.name,
    primaryWorkerName: row.primaryWorkerName,
    graph: JSON.parse(row.graphJson) as unknown,
    discoveryConfidence: row.discoveryConfidence,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    resources: resources.results.map((resource) => ({
      id: resource.id,
      applicationId: resource.applicationId,
      resourceType: resource.resourceType,
      resourceId: resource.resourceId,
      resourceName: resource.resourceName,
      bindingName: resource.bindingName || undefined,
      relationshipConfidence: resource.relationshipConfidence,
      discoveredBy: resource.discoveredBy,
      metadata: JSON.parse(resource.metadataJson || "{}") as Record<string, unknown>,
      firstSeenAt: resource.firstSeenAt,
      lastSeenAt: resource.lastSeenAt,
    })),
  };
}

export async function getAuditRun(env: AppEnv, userId: string, accountId: string, runId: string) {
  void userId;
  const run = await env.DB.prepare(
    "SELECT id, cloudflare_account_id as accountId, workflow_instance_id as workflowInstanceId, status, current_phase as currentPhase, progress_percent as progressPercent, started_at as startedAt, completed_at as completedAt, failed_at as failedAt, error_message as errorMessage, summary_json as summaryJson, created_at as createdAt FROM audit_runs WHERE cloudflare_account_id = ? AND id = ?",
  ).bind(accountId, runId).first<AuditRunRow>();
  if (!run) return null;
  const findings = await getFindings(env, userId, accountId, runId);
  return { ...run, summary: JSON.parse(run.summaryJson ?? "{}"), findings };
}

export async function listAuditRuns(env: AppEnv, userId: string, accountId: string) {
  void userId;
  const rows = await env.DB.prepare(
    "SELECT id, status, current_phase as currentPhase, progress_percent as progressPercent, summary_json as summaryJson, created_at as createdAt, completed_at as completedAt FROM audit_runs WHERE cloudflare_account_id = ? ORDER BY created_at DESC LIMIT 50",
  ).bind(accountId).all<Record<string, unknown>>();
  return rows.results.map((row) => ({ ...row, summary: JSON.parse(String(row.summaryJson ?? "{}")) }));
}

export async function getFindings(env: AppEnv, userId: string, accountId: string, runId?: string) {
  void userId;
  const sql = runId
    ? `SELECT f.* FROM findings f JOIN audit_runs r ON r.id = f.audit_run_id WHERE r.cloudflare_account_id = ? AND r.id = ? ORDER BY CASE f.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END, f.created_at DESC`
    : `SELECT f.* FROM findings f JOIN audit_runs r ON r.id = f.audit_run_id WHERE r.cloudflare_account_id = ? ORDER BY f.created_at DESC LIMIT 200`;
  const stmt = env.DB.prepare(sql);
  const rows = runId ? await stmt.bind(accountId, runId).all<Record<string, unknown>>() : await stmt.bind(accountId).all<Record<string, unknown>>();
  return rows.results.map((row) => ({
    id: row.id,
    auditRunId: row.audit_run_id,
    moduleKey: row.module_key,
    category: row.category,
    severity: row.severity,
    confidence: row.confidence,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    resourceName: row.resource_name,
    title: row.title,
    description: row.description,
    evidence: JSON.parse(String(row.evidence_json ?? "{}")),
    recommendation: row.recommendation,
    docsUrl: row.docs_url,
    fingerprint: row.fingerprint,
    createdAt: row.created_at,
  }));
}

export async function getAccountSourceAuditFindings(env: AppEnv, accountId: string) {
  const rows = await env.DB.prepare(
    `SELECT
       sf.id,
       sf.source_upload_id as uploadId,
       sf.application_id as applicationId,
       sf.severity,
       sf.category,
       sf.file_path as filePath,
       sf.title,
       sf.description,
       sf.evidence_json as evidenceJson,
       sf.recommendation,
       sf.created_at as createdAt,
       a.name as applicationName
     FROM source_audit_findings sf
     JOIN application_source_uploads su ON su.id = sf.source_upload_id
     LEFT JOIN applications a ON a.id = sf.application_id
     WHERE su.cloudflare_account_id = ?
     ORDER BY sf.created_at DESC
     LIMIT 200`,
  ).bind(accountId).all<Record<string, unknown>>();
  return rows.results.map((row) => ({
    id: row.id,
    auditRunId: row.uploadId,
    moduleKey: "source_code",
    category: normalizeSourceCategory(String(row.category ?? "maintainability")),
    severity: normalizeSourceSeverity(String(row.severity ?? "medium")),
    confidence: "medium",
    resourceType: "source_code",
    resourceId: row.applicationId,
    resourceName: row.applicationName ?? row.applicationId,
    title: row.title,
    description: row.description,
    evidence: { uploadId: row.uploadId, filePath: row.filePath, ...JSON.parse(String(row.evidenceJson ?? "{}")) },
    recommendation: row.recommendation,
    docsUrl: null,
    createdAt: row.createdAt,
  }));
}

export async function writeReportArtifact(env: AppEnv, runId: string, report: string) {
  const key = `reports/${runId}.json`;
  await env.AUDIT_ARTIFACTS.put(key, report, { httpMetadata: { contentType: "application/json" } });
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(report));
  const hashHex = Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await env.DB.prepare("INSERT INTO scan_artifacts (id, audit_run_id, artifact_type, storage, r2_key, content_hash, created_at) VALUES (?, ?, 'report_json', 'r2', ?, ?, ?)")
    .bind(newId("art"), runId, key, hashHex, nowIso())
    .run();
}

export type SourceFileRecord = { path: string; content: string; size: number };

export type WorkerSourceSnapshot = {
  id: string;
  accountId: string;
  applicationId: string;
  workerName: string;
  fileName: string;
  filesCount: number;
  scriptSizeBytes?: number;
  contentType?: string;
  createdAt: string;
  updatedAt: string;
};

export async function storeWorkerSourceSnapshot(env: AppEnv, input: { accountId: string; applicationId: string; workerName: string; files: SourceFileRecord[]; contentType?: string; scriptSizeBytes?: number }) {
  const id = newId("wsrc");
  const now = nowIso();
  const fileName = `Downloaded Worker source: ${input.workerName}`;
  const r2Key = `worker-source/${input.accountId}/${input.applicationId}/${id}.json`;
  await env.AUDIT_ARTIFACTS.put(r2Key, JSON.stringify({ workerName: input.workerName, files: input.files }, null, 2), { httpMetadata: { contentType: "application/json" } });
  await env.DB.prepare(
    "INSERT INTO worker_source_snapshots (id, cloudflare_account_id, application_id, worker_name, r2_key, file_name, files_count, script_size_bytes, content_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, input.accountId, input.applicationId, input.workerName, r2Key, fileName, input.files.length, input.scriptSizeBytes ?? null, input.contentType ?? null, now, now).run();
  return { id, fileName, filesCount: input.files.length, r2Key };
}

export async function listWorkerSourceSnapshots(env: AppEnv, accountId: string) {
  const rows = await env.DB.prepare(
    `SELECT
       ws.id,
       ws.cloudflare_account_id as accountId,
       ws.application_id as applicationId,
       ws.worker_name as workerName,
       ws.file_name as fileName,
       ws.files_count as filesCount,
       ws.script_size_bytes as scriptSizeBytes,
       ws.content_type as contentType,
       ws.created_at as createdAt,
       ws.updated_at as updatedAt,
       a.name as applicationName,
       a.primary_worker_name as primaryWorkerName
     FROM worker_source_snapshots ws
     JOIN applications a ON a.id = ws.application_id
     WHERE ws.cloudflare_account_id = ?
     ORDER BY ws.updated_at DESC`,
  ).bind(accountId).all<Record<string, unknown>>();
  return rows.results;
}

export async function getLatestWorkerSourceSnapshot(env: AppEnv, accountId: string, applicationId: string) {
  const snapshot = await env.DB.prepare(
    "SELECT id, cloudflare_account_id as accountId, application_id as applicationId, worker_name as workerName, r2_key as r2Key, file_name as fileName, files_count as filesCount, script_size_bytes as scriptSizeBytes, content_type as contentType, created_at as createdAt, updated_at as updatedAt FROM worker_source_snapshots WHERE cloudflare_account_id = ? AND application_id = ? ORDER BY updated_at DESC LIMIT 1",
  ).bind(accountId, applicationId).first<Record<string, string | number>>();
  if (!snapshot) return null;
  return snapshot;
}

export async function createSourceUploadFromWorkerSnapshot(env: AppEnv, input: { accountId: string; applicationId: string; model?: string }) {
  const snapshot = await getLatestWorkerSourceSnapshot(env, input.accountId, input.applicationId);
  if (!snapshot) return null;
  const object = await env.AUDIT_ARTIFACTS.get(String(snapshot.r2Key));
  const parsed = object ? await object.json<{ files?: SourceFileRecord[] }>() : { files: [] };
  const files = parsed.files ?? [];
  if (!files.length) return null;
  return createSourceUpload(env, { accountId: input.accountId, applicationId: input.applicationId, fileName: String(snapshot.fileName), files, model: input.model });
}

export async function getLatestSourceUploadStatus(env: AppEnv, accountId: string, applicationId: string) {
  return env.DB.prepare("SELECT id, status FROM application_source_uploads WHERE cloudflare_account_id = ? AND application_id = ? ORDER BY created_at DESC LIMIT 1")
    .bind(accountId, applicationId)
    .first<{ id: string; status: string }>();
}

export async function createSourceUpload(env: AppEnv, input: { accountId: string; applicationId: string; fileName: string; files: SourceFileRecord[]; gitUrl?: string; model?: string }) {
  const id = newId("src");
  const now = nowIso();
  const r2Key = `source/${input.accountId}/${input.applicationId}/${id}.json`;
  const files = prepareSourceFilesForReview(input.files);
  await env.AUDIT_ARTIFACTS.put(r2Key, JSON.stringify({ files }, null, 2), { httpMetadata: { contentType: "application/json" } });
  await env.DB.prepare(
    "INSERT INTO application_source_uploads (id, cloudflare_account_id, application_id, status, file_name, r2_key, files_count, git_url, source_ai_model, progress_percent, current_step, created_at, updated_at) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?, 0, 'Queued', ?, ?)",
  ).bind(id, input.accountId, input.applicationId, input.fileName, r2Key, files.length, input.gitUrl ?? null, input.model ?? null, now, now).run();
  return { id, status: "queued", r2Key };
}

export async function getLatestSourceUpload(env: AppEnv, accountId: string, applicationId: string) {
  const upload = await env.DB.prepare(
    "SELECT id, cloudflare_account_id as accountId, application_id as applicationId, status, file_name as fileName, r2_key as r2Key, files_count as filesCount, git_url as gitUrl, source_ai_model as sourceAiModel, progress_percent as progressPercent, current_step as currentStep, created_at as createdAt, updated_at as updatedAt FROM application_source_uploads WHERE cloudflare_account_id = ? AND application_id = ? ORDER BY created_at DESC LIMIT 1",
  ).bind(accountId, applicationId).first<Record<string, string | number>>();
  if (!upload) return null;
  const object = await env.AUDIT_ARTIFACTS.get(String(upload.r2Key));
  const parsed = object ? await object.json<{ files?: SourceFileRecord[] }>() : { files: [] };
  const findings = await getSourceAuditFindings(env, String(upload.id));
  return { upload, files: parsed.files ?? [], findings };
}

export async function getApplicationSourceState(env: AppEnv, accountId: string, applicationId: string) {
  const latest = await getLatestSourceUpload(env, accountId, applicationId) ?? { upload: null, files: [], findings: [] };
  const discoveredSource = await getLatestWorkerSourceSnapshot(env, accountId, applicationId);
  return { ...latest, discoveredSource };
}

export async function listSourceUploads(env: AppEnv, accountId: string) {
  const rows = await env.DB.prepare(
    `SELECT
       su.id,
       su.cloudflare_account_id as accountId,
       su.application_id as applicationId,
       su.status,
       su.file_name as fileName,
       su.files_count as filesCount,
       su.git_url as gitUrl,
       su.source_ai_model as sourceAiModel,
       su.progress_percent as progressPercent,
       su.current_step as currentStep,
       su.created_at as createdAt,
       su.updated_at as updatedAt,
       a.name as applicationName,
       a.primary_worker_name as primaryWorkerName,
       COUNT(sf.id) as findingsCount
     FROM application_source_uploads su
     JOIN applications a ON a.id = su.application_id
     LEFT JOIN source_audit_findings sf ON sf.source_upload_id = su.id
     WHERE su.cloudflare_account_id = ?
     GROUP BY su.id
     ORDER BY su.created_at DESC`,
  ).bind(accountId).all<Record<string, unknown>>();
  return rows.results;
}

export async function getSourceUploadFiles(env: AppEnv, uploadId: string) {
  const upload = await env.DB.prepare("SELECT r2_key as r2Key FROM application_source_uploads WHERE id = ?").bind(uploadId).first<{ r2Key: string }>();
  if (!upload) return [];
  const object = await env.AUDIT_ARTIFACTS.get(upload.r2Key);
  const parsed = object ? await object.json<{ files?: SourceFileRecord[] }>() : { files: [] };
  return parsed.files ?? [];
}

export async function getSourceUpload(env: AppEnv, uploadId: string) {
  return await env.DB.prepare("SELECT id, application_id as applicationId, status, r2_key as r2Key, git_url as gitUrl, source_ai_model as sourceAiModel FROM application_source_uploads WHERE id = ?").bind(uploadId).first<{ id: string; applicationId: string; status: string; r2Key: string; gitUrl?: string; sourceAiModel?: string }>();
}

export async function writeSourceUploadFiles(env: AppEnv, uploadId: string, files: SourceFileRecord[]) {
  const upload = await getSourceUpload(env, uploadId);
  if (!upload) return;
  const preparedFiles = prepareSourceFilesForReview(files);
  await env.AUDIT_ARTIFACTS.put(upload.r2Key, JSON.stringify({ files: preparedFiles }, null, 2), { httpMetadata: { contentType: "application/json" } });
  await env.DB.prepare("UPDATE application_source_uploads SET files_count = ?, updated_at = ? WHERE id = ?").bind(preparedFiles.length, nowIso(), uploadId).run();
}

export async function updateSourceUploadStatus(env: AppEnv, uploadId: string, status: string, progressPercent?: number, currentStep?: string) {
  await env.DB.prepare("UPDATE application_source_uploads SET status = ?, progress_percent = COALESCE(?, progress_percent), current_step = COALESCE(?, current_step), updated_at = ? WHERE id = ?")
    .bind(status, progressPercent ?? null, currentStep ?? null, nowIso(), uploadId)
    .run();
}

export async function cancelLatestSourceUpload(env: AppEnv, accountId: string, applicationId: string) {
  const upload = await env.DB.prepare("SELECT id, status FROM application_source_uploads WHERE cloudflare_account_id = ? AND application_id = ? ORDER BY created_at DESC LIMIT 1").bind(accountId, applicationId).first<{ id: string; status: string }>();
  if (!upload || !["queued", "running"].includes(upload.status)) return null;
  await updateSourceUploadStatus(env, upload.id, "cancelled", 100, "Cancelled");
  return { id: upload.id, status: "cancelled" };
}

export async function isSourceUploadCancelled(env: AppEnv, uploadId: string) {
  const upload = await env.DB.prepare("SELECT status FROM application_source_uploads WHERE id = ?").bind(uploadId).first<{ status: string }>();
  return !upload || upload.status === "cancelled";
}

export async function replaceSourceAuditFindings(env: AppEnv, uploadId: string, applicationId: string, findings: Array<{ severity: string; category: string; filePath?: string; title: string; description: string; evidence: Record<string, unknown>; recommendation: string }>) {
  const upload = await env.DB.prepare("SELECT id FROM application_source_uploads WHERE id = ? AND application_id = ?").bind(uploadId, applicationId).first<{ id: string }>();
  if (!upload) return;
  await env.DB.prepare("DELETE FROM source_audit_findings WHERE source_upload_id = ?").bind(uploadId).run();
  const now = nowIso();
  for (const finding of findings) {
    await env.DB.prepare(
      "INSERT INTO source_audit_findings (id, source_upload_id, application_id, severity, category, file_path, title, description, evidence_json, recommendation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(newId("sf"), uploadId, applicationId, finding.severity, finding.category, finding.filePath ?? null, finding.title, finding.description, JSON.stringify(finding.evidence), finding.recommendation, now).run();
  }
}

export async function replaceSourceAuditGlobalFindings(env: AppEnv, accountId: string, uploadId: string, applicationId: string, findings: Array<{ severity: string; category: string; filePath?: string; title: string; description: string; evidence: Record<string, unknown>; recommendation: string }>) {
  const latestAudit = await env.DB.prepare("SELECT id FROM audit_runs WHERE cloudflare_account_id = ? ORDER BY created_at DESC LIMIT 1").bind(accountId).first<{ id: string }>();
  if (!latestAudit) return;
  const application = await env.DB.prepare("SELECT name FROM applications WHERE id = ?").bind(applicationId).first<{ name: string }>();
  await env.DB.prepare("DELETE FROM findings WHERE audit_run_id = ? AND module_key = 'source_code' AND resource_id = ?").bind(latestAudit.id, applicationId).run();
  if (!application) return;
  const now = nowIso();
  for (const finding of findings) {
    await env.DB.prepare(
      `INSERT INTO findings (id, audit_run_id, module_key, category, severity, confidence, resource_type, resource_id, resource_name, title, description, evidence_json, recommendation, docs_url, fingerprint, created_at)
       VALUES (?, ?, 'source_code', ?, ?, 'medium', 'source_code', ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    ).bind(newId("fnd"), latestAudit.id, normalizeSourceCategory(finding.category), normalizeSourceSeverity(finding.severity), applicationId, application.name, finding.title, finding.description, JSON.stringify({ uploadId, filePath: finding.filePath, ...finding.evidence }), finding.recommendation, `source_code|${applicationId}|${finding.title}|${finding.filePath ?? ""}`, now).run();
  }
}

function normalizeSourceCategory(category: string) {
  if (["limits", "security", "anti-patterns", "cost", "deployment", "reliability", "performance", "observability", "data modeling", "maintainability"].includes(category)) return category;
  return category === "architecture" ? "maintainability" : "maintainability";
}

function normalizeSourceSeverity(severity: string) {
  return ["critical", "high", "medium", "low", "info"].includes(severity) ? severity : "medium";
}

async function getSourceAuditFindings(env: AppEnv, uploadId: string) {
  const rows = await env.DB.prepare(
    "SELECT id, source_upload_id as uploadId, application_id as applicationId, severity, category, file_path as filePath, title, description, evidence_json as evidenceJson, recommendation, created_at as createdAt FROM source_audit_findings WHERE source_upload_id = ? ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END, created_at DESC",
  ).bind(uploadId).all<Record<string, unknown>>();
  return rows.results.map((row) => ({ ...row, evidence: JSON.parse(String(row.evidenceJson ?? "{}")) }));
}

export async function deleteAuditRun(env: AppEnv, accountId: string, runId: string) {
  const run = await env.DB.prepare("SELECT id FROM audit_runs WHERE cloudflare_account_id = ? AND id = ?")
    .bind(accountId, runId)
    .first<{ id: string }>();
  if (!run) return false;

  const artifacts = await env.DB.prepare("SELECT r2_key as r2Key FROM scan_artifacts WHERE audit_run_id = ? AND storage = 'r2' AND r2_key IS NOT NULL")
    .bind(runId)
    .all<{ r2Key: string }>();
  await Promise.all(artifacts.results.map((artifact) => env.AUDIT_ARTIFACTS.delete(artifact.r2Key)));

  await env.DB.prepare("DELETE FROM findings WHERE audit_run_id = ?").bind(runId).run();
  await env.DB.prepare("DELETE FROM audit_modules WHERE audit_run_id = ?").bind(runId).run();
  await env.DB.prepare("DELETE FROM scan_artifacts WHERE audit_run_id = ?").bind(runId).run();
  await env.DB.prepare("DELETE FROM audit_runs WHERE id = ?").bind(runId).run();
  return true;
}

export async function deleteAccountData(env: AppEnv, userId: string, accountId: string) {
  const auditRows = await env.DB.prepare("SELECT id FROM audit_runs WHERE user_id = ? AND cloudflare_account_id = ?").bind(userId, accountId).all<{ id: string }>();
  const applicationRows = await env.DB.prepare("SELECT id FROM applications WHERE cloudflare_account_id = ?").bind(accountId).all<{ id: string }>();
  const artifactRows = await env.DB.prepare("SELECT r2_key as r2Key FROM scan_artifacts WHERE audit_run_id IN (SELECT id FROM audit_runs WHERE user_id = ? AND cloudflare_account_id = ?) AND storage = 'r2' AND r2_key IS NOT NULL").bind(userId, accountId).all<{ r2Key: string }>();
  const sourceArtifactRows = await env.DB.prepare("SELECT r2_key as r2Key FROM application_source_uploads WHERE cloudflare_account_id = ? AND r2_key IS NOT NULL").bind(accountId).all<{ r2Key: string }>();
  const workerSourceArtifactRows = await env.DB.prepare("SELECT r2_key as r2Key FROM worker_source_snapshots WHERE cloudflare_account_id = ? AND r2_key IS NOT NULL").bind(accountId).all<{ r2Key: string }>();
  const auditIds = auditRows.results.map((row) => row.id);
  const applicationIds = applicationRows.results.map((row) => row.id);

  await Promise.all([...artifactRows.results, ...sourceArtifactRows.results, ...workerSourceArtifactRows.results].map((artifact) => env.AUDIT_ARTIFACTS.delete(artifact.r2Key)));
  await env.DB.batch([
    ...auditIds.flatMap((runId) => [
      env.DB.prepare("DELETE FROM findings WHERE audit_run_id = ?").bind(runId),
      env.DB.prepare("DELETE FROM audit_modules WHERE audit_run_id = ?").bind(runId),
      env.DB.prepare("DELETE FROM scan_artifacts WHERE audit_run_id = ?").bind(runId),
    ]),
    ...applicationIds.flatMap((applicationId) => [
      env.DB.prepare("DELETE FROM source_audit_findings WHERE application_id = ?").bind(applicationId),
      env.DB.prepare("DELETE FROM application_source_uploads WHERE application_id = ?").bind(applicationId),
      env.DB.prepare("DELETE FROM worker_source_snapshots WHERE application_id = ?").bind(applicationId),
      env.DB.prepare("DELETE FROM application_resources WHERE application_id = ?").bind(applicationId),
    ]),
    env.DB.prepare("DELETE FROM application_source_uploads WHERE cloudflare_account_id = ?").bind(accountId),
    env.DB.prepare("DELETE FROM worker_source_snapshots WHERE cloudflare_account_id = ?").bind(accountId),
    env.DB.prepare("DELETE FROM audit_runs WHERE user_id = ? AND cloudflare_account_id = ?").bind(userId, accountId),
    env.DB.prepare("DELETE FROM finding_states WHERE cloudflare_account_id = ?").bind(accountId),
    env.DB.prepare("DELETE FROM applications WHERE cloudflare_account_id = ?").bind(accountId),
  ]);
}

function safeParseJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}
