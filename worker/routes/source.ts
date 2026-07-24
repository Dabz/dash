import { createSourceUploadFromWorkerSnapshot, getLatestSourceUploadStatus, listSourceUploads, listWorkerSourceSnapshots } from "../audit/repository";
import { getConnectionForAccount } from "../auth/oauth";
import { assertCsrf } from "../auth/sessions";
import { requireFreshCloudflareToken } from "../auth/token-expiry";
import { json, methodNotAllowed } from "../lib/json";
import type { AppEnv, Session } from "../types";

const SOURCE_AUDIT_MODELS = new Set(["@cf/moonshotai/kimi-k2.7-code", "@cf/moonshotai/kimi-k2.6", "@cf/zai-org/glm-5.2"]);

export async function handleSourceRoutes(request: Request, env: AppEnv, session: Session, accountId: string, pathParts: string[] = []) {
  const connection = await getConnectionForAccount(env, session.userId, accountId);
  if (!connection) return json({ error: "account_not_connected" }, { status: 404 });
  if (request.method === "GET" && pathParts.length === 0) return json({ uploads: await listSourceUploads(env, accountId), discoveredSources: await listWorkerSourceSnapshots(env, accountId) });
  if (request.method === "POST" && pathParts[0] === "audit-discovered") {
    assertCsrf(request, session);
    const expiredTokenResponse = await requireFreshCloudflareToken(request, env, session, connection);
    if (expiredTokenResponse) return expiredTokenResponse;
    const body = await request.json().catch(() => ({})) as { model?: string };
    const model = body.model && SOURCE_AUDIT_MODELS.has(body.model) ? body.model : "@cf/zai-org/glm-5.2";
    const snapshots = await listWorkerSourceSnapshots(env, accountId);
    const latestByApplication = new Map<string, typeof snapshots[number]>();
    for (const snapshot of snapshots) if (typeof snapshot.applicationId === "string" && !latestByApplication.has(snapshot.applicationId)) latestByApplication.set(snapshot.applicationId, snapshot);
    const started: Array<{ applicationId: string; uploadId: string }> = [];
    const skipped: Array<{ applicationId: string; reason: string }> = [];
    for (const applicationId of latestByApplication.keys()) {
      const latestUpload = await getLatestSourceUploadStatus(env, accountId, applicationId);
      if (latestUpload && ["queued", "running", "completed"].includes(latestUpload.status)) {
        skipped.push({ applicationId, reason: latestUpload.status });
        continue;
      }
      const upload = await createSourceUploadFromWorkerSnapshot(env, { accountId, applicationId, model });
      if (!upload) {
        skipped.push({ applicationId, reason: "no_discovered_source" });
        continue;
      }
      await env.SOURCE_AUDIT_WORKFLOW.create({ id: upload.id, params: { uploadId: upload.id, accountId, applicationId, connectionId: connection.id, model } });
      started.push({ applicationId, uploadId: upload.id });
    }
    return json({ started, skipped });
  }
  return methodNotAllowed();
}
