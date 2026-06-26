import type { AppEnv, Session } from "../types";
import { json, methodNotAllowed, notFound } from "../lib/json";
import { assertCsrf } from "../auth/sessions";
import { disconnectAccount, getConnectionForAccount, listConnections } from "../auth/oauth";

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

  return request.method === "GET" || request.method === "DELETE" ? notFound() : methodNotAllowed();
}
