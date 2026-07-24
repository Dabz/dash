import type { AppEnv, Session } from "../types";
import { json, methodNotAllowed, notFound } from "../lib/json";
import { assertCsrf, clearSessionCookie, revokeSession } from "../auth/sessions";
import { disconnectAccount, getConnectionForAccount, listConnections } from "../auth/oauth";
import { deleteAccountData } from "../audit/repository";

export async function handleAccounts(request: Request, env: AppEnv, session: Session, pathParts: string[]) {
  if (request.method === "GET" && pathParts.length === 0) {
    return json({ accounts: await listConnections(env, session.userId) });
  }

  if (request.method === "GET" && pathParts.length === 1) {
    const connection = await getConnectionForAccount(env, session.userId, pathParts[0]);
    return connection ? json({ account: connection }) : notFound();
  }

  if (request.method === "DELETE" && pathParts.length === 2 && pathParts[1] === "connection") {
    assertCsrf(request, session);
    await disconnectAccount(env, session.userId, pathParts[0]);
    return json({ ok: true });
  }

  if (request.method === "DELETE" && pathParts.length === 1) {
    assertCsrf(request, session);
    const connection = await getConnectionForAccount(env, session.userId, pathParts[0]);
    if (!connection) return notFound();
    await deleteAccountData(env, session.userId, pathParts[0]);
    await disconnectAccount(env, session.userId, pathParts[0]);
    await revokeSession(request, env);
    const response = json({ ok: true, loggedOut: true });
    response.headers.append("set-cookie", clearSessionCookie());
    return response;
  }

  return request.method === "GET" || request.method === "DELETE" ? notFound() : methodNotAllowed();
}
