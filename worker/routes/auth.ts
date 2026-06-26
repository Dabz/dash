import type { AppEnv } from "../types";
import { completeOAuth, startOAuth } from "../auth/oauth";
import { clearSessionCookie, getSession, revokeSession } from "../auth/sessions";
import { json, methodNotAllowed } from "../lib/json";

export async function handleAuthRoutes(request: Request, env: AppEnv, path: string) {
  if (path === "/api/session" && request.method === "GET") {
    const session = await getSession(request, env);
    const user = session ? await env.DB.prepare("SELECT email, name FROM users WHERE id = ?").bind(session.userId).first<{ email?: string; name?: string }>() : null;
    return json({ authenticated: Boolean(session), csrfToken: session?.csrfToken, userId: session?.userId, user });
  }
  if (path === "/api/logout" && request.method === "POST") {
    await revokeSession(request, env);
    const response = json({ ok: true });
    response.headers.append("set-cookie", clearSessionCookie());
    return response;
  }
  if (path === "/api/oauth/start" && request.method === "GET") return startOAuth(request, env);
  if (path === "/api/oauth/callback" && request.method === "GET") return completeOAuth(request, env);
  return methodNotAllowed();
}
