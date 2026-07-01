import { listSourceUploads } from "../audit/repository";
import { getConnectionForAccount } from "../auth/oauth";
import { json, methodNotAllowed } from "../lib/json";
import type { AppEnv, Session } from "../types";

export async function handleSourceRoutes(request: Request, env: AppEnv, session: Session, accountId: string) {
  const connection = await getConnectionForAccount(env, session.userId, accountId);
  if (!connection) return json({ error: "account_not_connected" }, { status: 404 });
  if (request.method !== "GET") return methodNotAllowed();
  return json({ uploads: await listSourceUploads(env, accountId) });
}
