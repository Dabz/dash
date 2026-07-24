import { cancelLatestSourceUpload, createManualApplication, createSourceUpload, createSourceUploadFromWorkerSnapshot, deleteManualApplication, getApplication, getApplicationSourceState, getFindings, listApplications, listAuditRuns } from "../audit/repository";
import { getConnectionForAccount } from "../auth/oauth";
import { assertCsrf } from "../auth/sessions";
import { requireFreshCloudflareToken } from "../auth/token-expiry";
import { json, methodNotAllowed, notFound } from "../lib/json";
import { sourceFilesFromFormData } from "../source-audit/upload";
import type { AppEnv, Session } from "../types";

const SOURCE_AUDIT_MODELS = new Set(["@cf/moonshotai/kimi-k2.7-code", "@cf/moonshotai/kimi-k2.6", "@cf/zai-org/glm-5.2"]);

export async function handleApplications(request: Request, env: AppEnv, session: Session, accountId: string, pathParts: string[]) {
  const connection = await getConnectionForAccount(env, session.userId, accountId);
  if (!connection) return json({ error: "account_not_connected" }, { status: 404 });

  if (request.method === "GET" && pathParts.length === 0) {
    return json({ applications: await listApplications(env, accountId) });
  }

  if (request.method === "POST" && pathParts.length === 0) {
    assertCsrf(request, session);
    const expiredTokenResponse = await requireFreshCloudflareToken(request, env, session, connection);
    if (expiredTokenResponse) return expiredTokenResponse;
    const formData = await request.formData();
    const applicationName = typeof formData.get("applicationName") === "string" ? String(formData.get("applicationName")).trim() : "";
    const gitUrl = typeof formData.get("gitUrl") === "string" ? String(formData.get("gitUrl")).trim() : "";
    const requestedModel = typeof formData.get("model") === "string" ? String(formData.get("model")) : "";
    const model = SOURCE_AUDIT_MODELS.has(requestedModel) ? requestedModel : "@cf/zai-org/glm-5.2";
    const zipFile = uploadedZipFile(formData);
    if (!applicationName) return json({ error: "application_name_required" }, { status: 400 });
    if (applicationName.length > 120) return json({ error: "application_name_too_long" }, { status: 400 });
    if (gitUrl && zipFile) return json({ error: "choose_zip_or_git_url" }, { status: 400 });
    if (!gitUrl && !zipFile) return json({ error: "source_required" }, { status: 400 });
    if (gitUrl && !isValidHttpUrl(gitUrl)) return json({ error: "invalid_git_url" }, { status: 400 });
    if (zipFile && !zipFile.name.toLowerCase().endsWith(".zip")) return json({ error: "zip_required" }, { status: 400 });
    const { fileName, files } = zipFile ? await sourceFilesFromFormData(formData) : { fileName: "Git repository", files: [] };
    if (zipFile && !files.length) return json({ error: "no_source_files" }, { status: 400 });
    const application = await createManualApplication(env, accountId, applicationName);
    if (!application?.id) return json({ error: "application_name_not_unique" }, { status: 409 });
    const upload = await createSourceUpload(env, { accountId, applicationId: application.id, fileName: gitUrl || fileName, files, gitUrl: gitUrl || undefined, model });
    await env.SOURCE_AUDIT_WORKFLOW.create({ id: upload.id, params: { uploadId: upload.id, accountId, applicationId: application.id, connectionId: connection.id, model } });
    return json({ application, upload: { id: upload.id, status: upload.status }, filesCount: files.length }, { status: 201 });
  }

  if (pathParts.length === 2 && pathParts[1] === "source") {
    const application = await getApplication(env, accountId, pathParts[0]);
    if (!application) return notFound();
    if (request.method === "GET") return json(await getApplicationSourceState(env, accountId, application.id));
    if (request.method === "DELETE") {
      assertCsrf(request, session);
      const upload = await cancelLatestSourceUpload(env, accountId, application.id);
      return upload ? json({ upload }) : notFound();
    }
    if (request.method === "POST") {
      assertCsrf(request, session);
      const expiredTokenResponse = await requireFreshCloudflareToken(request, env, session, connection);
      if (expiredTokenResponse) return expiredTokenResponse;
      const formData = await request.formData();
      const gitUrl = typeof formData.get("gitUrl") === "string" ? String(formData.get("gitUrl")).trim() : "";
      const sourceMode = typeof formData.get("sourceMode") === "string" ? String(formData.get("sourceMode")) : "discovered";
      const requestedModel = typeof formData.get("model") === "string" ? String(formData.get("model")) : "";
      const model = SOURCE_AUDIT_MODELS.has(requestedModel) ? requestedModel : "@cf/zai-org/glm-5.2";
      const { fileName, files } = await sourceFilesFromFormData(formData);
      const useDiscoveredSource = sourceMode === "discovered" && !files.length && !gitUrl;
      if (!files.length && !gitUrl && !useDiscoveredSource) return json({ error: "no_source_files" }, { status: 400 });
      const upload = useDiscoveredSource
        ? await createSourceUploadFromWorkerSnapshot(env, { accountId, applicationId: application.id, model })
        : await createSourceUpload(env, { accountId, applicationId: application.id, fileName: gitUrl || fileName, files, gitUrl: gitUrl || undefined, model });
      if (!upload) return json({ error: "discovered_source_not_found" }, { status: 404 });
      await env.SOURCE_AUDIT_WORKFLOW.create({ id: upload.id, params: { uploadId: upload.id, accountId, applicationId: application.id, connectionId: connection.id, model } });
      return json({ upload: { id: upload.id, status: upload.status }, filesCount: files.length }, { status: 201 });
    }
    return methodNotAllowed();
  }

  if (request.method === "GET" && pathParts.length === 1) {
    const application = await getApplication(env, accountId, pathParts[0]);
    if (!application) return notFound();
    const audits = await listAuditRuns(env, session.userId, accountId);
    const findings = (await getFindings(env, session.userId, accountId)).filter((finding) => {
      if (finding.resourceType === "source_code" && finding.resourceId === application.id) return true;
      if (finding.resourceType === "worker" && finding.resourceName === application.primaryWorkerName) return true;
      return application.resources.some((resource) => resource.resourceId === finding.resourceId || resource.resourceName === finding.resourceName);
    });
    return json({ application, audits, findings });
  }

  if (request.method === "DELETE" && pathParts.length === 1) {
    assertCsrf(request, session);
    const result = await deleteManualApplication(env, accountId, pathParts[0]);
    if (result === "not_found") return notFound();
    if (result === "not_manual") return json({ error: "manual_applications_only" }, { status: 409 });
    return json({ ok: true });
  }

  return request.method === "GET" ? notFound() : methodNotAllowed();
}

function uploadedZipFile(formData: FormData) {
  const source = formData.get("source");
  return source instanceof File && source.name ? source : null;
}

function isValidHttpUrl(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
