import { getAgentByName } from "agents";
import type { AppEnv, Session } from "../types";
import { getConnectionForAccount } from "../auth/oauth";
import { assertCsrf } from "../auth/sessions";
import { requireFreshCloudflareToken } from "../auth/token-expiry";
import { deleteAuditRun, getAccountSourceAuditFindings, getAuditRun, getFindings, listAuditRuns } from "../audit/repository";
import { json, methodNotAllowed, notFound, readJson } from "../lib/json";
import { auditSessionAgentName } from "../agents/names";

export async function handleAudits(request: Request, env: AppEnv, session: Session, accountId: string, pathParts: string[]) {
  const connection = await getConnectionForAccount(env, session.userId, accountId);
  if (!connection) return json({ error: "account_not_connected" }, { status: 404 });

  if (request.method === "GET" && pathParts.length === 0) {
    return json({ audits: await listAuditRuns(env, session.userId, accountId) });
  }

  if (request.method === "POST" && pathParts.length === 0) {
    assertCsrf(request, session);
    const expiredTokenResponse = await requireFreshCloudflareToken(request, env, session, connection);
    if (expiredTokenResponse) return expiredTokenResponse;
    const body = await readJson<{ requestedModules?: string[] }>(request);
    const agent = await getAgentByName(env.AUDIT_SESSION_AGENT, auditSessionAgentName(session.userId, accountId));
    const result = await agent.startAudit({ userId: session.userId, accountId, requestedModules: body.requestedModules });
    return json(result, { status: 201 });
  }

  if (request.method === "GET" && pathParts.length === 1 && pathParts[0] === "findings") {
    const findings = await getFindings(env, session.userId, accountId);
    const sourceFindings = await getAccountSourceAuditFindings(env, accountId);
    return json({ findings: dedupeFindings([...sourceFindings, ...findings]) });
  }

  if (request.method === "GET" && pathParts.length === 1) {
    const run = await getAuditRun(env, session.userId, accountId, pathParts[0]);
    return run ? json({ audit: run }) : notFound();
  }

  if (request.method === "DELETE" && pathParts.length === 1) {
    assertCsrf(request, session);
    const deleted = await deleteAuditRun(env, accountId, pathParts[0]);
    return deleted ? json({ ok: true }) : notFound();
  }

  if (request.method === "GET" && pathParts.length === 2 && pathParts[1] === "report.json") {
    const run = await getAuditRun(env, session.userId, accountId, pathParts[0]);
    if (!run) return notFound();
    return json(run);
  }

  return request.method === "GET" || request.method === "POST" ? notFound() : methodNotAllowed();
}

function dedupeFindings(findings: Array<{ resourceType?: unknown; resourceId?: unknown; title?: unknown; evidence?: unknown; createdAt?: unknown }>) {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const evidence = typeof finding.evidence === "object" && finding.evidence !== null ? finding.evidence as Record<string, unknown> : {};
    const key = `${finding.resourceType ?? ""}:${finding.resourceId ?? ""}:${finding.title ?? ""}:${evidence.filePath ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
