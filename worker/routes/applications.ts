import { cancelLatestSourceUpload, createSourceUpload, getApplication, getFindings, getLatestSourceUpload, listApplications, listAuditRuns } from "../audit/repository";
import { getConnectionForAccount } from "../auth/oauth";
import { assertCsrf } from "../auth/sessions";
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

  if (pathParts.length === 2 && pathParts[1] === "source") {
    const application = await getApplication(env, accountId, pathParts[0]);
    if (!application) return notFound();
    if (request.method === "GET") return json(await getLatestSourceUpload(env, accountId, application.id) ?? { upload: null, files: [], findings: [] });
    if (request.method === "DELETE") {
      assertCsrf(request, session);
      const upload = await cancelLatestSourceUpload(env, accountId, application.id);
      return upload ? json({ upload }) : notFound();
    }
    if (request.method === "POST") {
      assertCsrf(request, session);
      const formData = await request.formData();
      const gitUrl = typeof formData.get("gitUrl") === "string" ? String(formData.get("gitUrl")).trim() : "";
      const requestedModel = typeof formData.get("model") === "string" ? String(formData.get("model")) : "";
      const model = SOURCE_AUDIT_MODELS.has(requestedModel) ? requestedModel : "@cf/zai-org/glm-5.2";
      const { fileName, files } = await sourceFilesFromFormData(formData);
      if (!files.length && !gitUrl) return json({ error: "no_source_files" }, { status: 400 });
      const upload = await createSourceUpload(env, { accountId, applicationId: application.id, fileName: gitUrl || fileName, files, gitUrl: gitUrl || undefined, model });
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

  return request.method === "GET" ? notFound() : methodNotAllowed();
}
