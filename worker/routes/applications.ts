import { getApplication, getFindings, listApplications, listAuditRuns } from "../audit/repository";
import { getConnectionForAccount } from "../auth/oauth";
import { json, methodNotAllowed, notFound } from "../lib/json";
import type { AppEnv, Session } from "../types";

export async function handleApplications(request: Request, env: AppEnv, session: Session, accountId: string, pathParts: string[]) {
  const connection = await getConnectionForAccount(env, session.userId, accountId);
  if (!connection) return json({ error: "account_not_connected" }, { status: 404 });

  if (request.method === "GET" && pathParts.length === 0) {
    return json({ applications: await listApplications(env, accountId) });
  }

  if (request.method === "GET" && pathParts.length === 1) {
    const application = await getApplication(env, accountId, pathParts[0]);
    if (!application) return notFound();
    const audits = await listAuditRuns(env, session.userId, accountId);
    const findings = (await getFindings(env, session.userId, accountId)).filter((finding) => {
      if (finding.resourceType === "worker" && finding.resourceName === application.primaryWorkerName) return true;
      return application.resources.some((resource) => resource.resourceId === finding.resourceId || resource.resourceName === finding.resourceName);
    });
    return json({ application, audits, findings });
  }

  return request.method === "GET" ? notFound() : methodNotAllowed();
}
