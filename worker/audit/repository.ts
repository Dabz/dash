import type { AppEnv, AuditFinding, AuditStatus, ModuleStatus } from "../types";
import { newId, nowIso } from "../lib/ids";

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

export async function writeReportArtifact(env: AppEnv, runId: string, report: string) {
  const key = `reports/${runId}.json`;
  await env.AUDIT_ARTIFACTS.put(key, report, { httpMetadata: { contentType: "application/json" } });
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(report));
  const hashHex = Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await env.DB.prepare("INSERT INTO scan_artifacts (id, audit_run_id, artifact_type, storage, r2_key, content_hash, created_at) VALUES (?, ?, 'report_json', 'r2', ?, ?, ?)")
    .bind(newId("art"), runId, key, hashHex, nowIso())
    .run();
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
