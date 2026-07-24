import type { AccountConnection, AppEnv, Session } from "../types";
import { json } from "../lib/json";
import { clearSessionCookie, revokeSession } from "./sessions";

export async function expiredTokenLogoutResponse(request: Request, env: AppEnv) {
  await revokeSession(request, env);
  const response = json({ error: "token_expired", message: "Your Cloudflare token expired. Please log in again." }, { status: 401 });
  response.headers.append("set-cookie", clearSessionCookie());
  return response;
}

export async function requireFreshCloudflareToken(request: Request, env: AppEnv, _session: Session, connection: AccountConnection) {
  if (!connection.tokenExpiresAt) return null;
  const expiresAt = Date.parse(connection.tokenExpiresAt);
  if (!Number.isFinite(expiresAt)) return null;
  return expiresAt <= Date.now() ? expiredTokenLogoutResponse(request, env) : null;
}
