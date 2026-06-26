import type { AppEnv, Session } from "../types";
import { addSeconds, newId, nowIso } from "../lib/ids";
import { hmacSha256, randomToken } from "./crypto";

const COOKIE_NAME = "dd_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;

export async function createSession(env: AppEnv, userId: string) {
  const id = newId("ses");
  const csrfToken = randomToken();
  const now = nowIso();
  const expiresAt = addSeconds(new Date(), SESSION_TTL_SECONDS);
  await env.DB.prepare(
    "INSERT INTO sessions (id, user_id, csrf_token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
  ).bind(await hashSessionId(env, id), userId, csrfToken, expiresAt, now).run();
  return { id, userId, csrfToken, expiresAt } satisfies Session;
}

export async function getSession(request: Request, env: AppEnv) {
  const raw = getCookie(request, COOKIE_NAME);
  if (!raw) return null;
  const row = await env.DB.prepare(
    "SELECT id, user_id as userId, csrf_token as csrfToken, expires_at as expiresAt FROM sessions WHERE id = ? AND revoked_at IS NULL AND expires_at > ?",
  ).bind(await hashSessionId(env, raw), nowIso()).first<Session>();
  return row ?? null;
}

export async function revokeSession(request: Request, env: AppEnv) {
  const raw = getCookie(request, COOKIE_NAME);
  if (!raw) return;
  await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").bind(nowIso(), await hashSessionId(env, raw)).run();
}

export function sessionCookie(session: Session) {
  return `${COOKIE_NAME}=${session.id}; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=${new Date(session.expiresAt).toUTCString()}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function assertCsrf(request: Request, session: Session) {
  const sent = request.headers.get("x-csrf-token");
  if (!sent || sent !== session.csrfToken) throw new Response(JSON.stringify({ error: "csrf_failed" }), { status: 403 });
}

function getCookie(request: Request, name: string) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

async function hashSessionId(env: AppEnv, sessionId: string) {
  return hmacSha256(env.DOCTOR_SESSION_SIGNING_KEY, sessionId);
}
