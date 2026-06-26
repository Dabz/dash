import * as oidc from "openid-client";
import type { AccountConnection, AppEnv } from "../types";
import { addSeconds, newId, nowIso } from "../lib/ids";
import { decryptString, encryptString } from "./crypto";
import { createSession, sessionCookie } from "./sessions";
import { CloudflareApiClient } from "../cloudflare/rest-client";

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  claims?: () => oidc.IDToken | undefined;
};

type CloudflareAccount = {
  id: string;
  name: string;
};

type DashUserIdentity = {
  cloudflareUserId: string;
  email?: string;
  name?: string;
};

type CloudflareUser = {
  id: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
};

const CLOUDFLARE_OIDC_URL = "https://dash.cloudflare.com";
const DEVELOPER_PLATFORM_SCOPES = [
  "cf-agents.read",
  "cloud-connector.read",
  "cloudchamber.read",
  "constellation.read",
  "d1.read",
  "flagship.read",
  "query-cache.read",
  "mcp-portals.read",
  "page.read",
  "pipelines.read",
  "pubsub.read",
  "queues.read",
  "realtime.realtime",
  "vectorize.read",
  "workers-ci.read",
  "containers.read",
  "workers-kv-storage.read",
  "workers-observability.read",
  "r2-catalog.read",
  "workers-r2.read",
  "workers-routes.read",
  "workers-scripts.read",
  "workers-tail.read",
];

const AI_SCOPES = [
  "aiaudit.read",
  "aig.read",
  "agw.read",
  "rag.read",
  "firewall-for-ai.read",
  "ai.read",
];

const DNS_AND_ZONE_SCOPES = [
  "account-dns-settings.read",
  "dns-firewall.read",
  "dns.read",
  "dns-view.read",
  "registrar-domains.read",
  "zone-custom-asset.read",
  "zone-dns-settings.read",
  "zone.read",
  "zone-settings.read",
  "zone-versioning.read",
];

const APP_SECURITY_SCOPES = [
  "fraud-detection-pii.read",
  "account-firewall-access-rules.read",
  "account-security-center-insights.read",
  "account-waf.read",
  "request-tracer.read",
  "reports-application-security-report.read",
  "bot-management-feedback.read",
  "bot-management.read",
  "cloudforce-one.read",
  "ddos-botnet-feed.read",
  "ddos-protection.read",
  "api-gateway.read",
  "domain-page.shield",
  "domain-page-shield.read",
  "firewall-services.read",
  "fraud-detection.read",
  "http-applications.read",
  "http-ddos-managed-ruleset.read",
  "iot.read",
  "l4-ddos-managed-ruleset.read",
  "page-rules.read",
  "precursor.read",
  "sanitize.read",
  "tag.read",
  "trust-and-safety.read",
  "challenge-widgets.read",
  "url-scanner.read",
  "zaraz.read",
  "zone-security-center-insights.read",
  "zone-waf.read",
];

const RULES_CONFIGURATION_SCOPES = [
  "account-custom-error-rules.read",
  "account-custom-pages.read",
  "account-rule-lists.read",
  "account-rulesets.read",
  "config-settings.read",
  "custom-errors.read",
  "custom-pages.read",
  "dynamic-redirect.read",
  "managed-headers.read",
  "mass-url-redirects.read",
  "origin.read",
  "response-compression.read",
  "select-configuration.read",
  "snippets.read",
  "transform-rules.read",
  "zone-transform-rules.read",
];

const ZERO_TRUST_SCOPES = [
  "access-app.read",
  "access.read",
  "zone-access.read",
  "access-audit-log.read",
  "access-custom-page.read",
  "access-device-posture.read",
  "access-group.read",
  "access-idp.read",
  "access-key.read",
  "access-certificate.read",
  "access-org.read",
  "access-acct.read",
  "access-policy.read",
  "access-policy-test.read",
  "access-population.read",
  "access-saml-certificate.read",
  "access-scim-log.read",
  "access-ssh-auditing.read",
  "access-service-token.read",
  "access-tag.read",
  "access-users.read",
  "casb.read",
  "teams-cds-compute-account.read",
  "teams-dex.read",
  "teams-connector-cloudflared.monitoring",
  "teams-connector-warp.read",
  "teams-connector-cloudflared.read",
  "teams-connectors.read",
  "teams-networks.read",
  "argotunnel.read",
  "teams-secure.location",
  "dls.read",
  "teams.read",
  "teams-resilience.read",
];

const ANALYTICS_LOGS_SCOPES = [
  "account-analytics.read",
  "analytics.read",
  "intel.read",
  "account-logs.read",
  "logs.read",
  "radar.read",
];

const NETWORK_SERVICES_SCOPES = [
  "account-waiting-rooms.read",
  "address-maps.read",
  "chinanetwork-steering.read",
  "connectivity-directory.read",
  "healthcheck.read",
  "ip-prefix-bgp-on-demand.read",
  "ip-prefix.read",
  "load-balancers-account.read",
  "load-balancers.read",
  "load-balancing-monitors-and-pools.read",
  "pcaps-api.read",
  "magic-firewall.read",
  "fbm.read",
  "magic-transit.read",
  "magic-wan.read",
  "waiting-rooms.read",
];

const MEDIA_SCOPES = ["calls.read", "images.read", "moq.read", "stream.read"];

const EMAIL_MESSAGING_SCOPES = [
  "cloud-email-security.read",
  "email-routing-address.read",
  "email-routing-rule.read",
  "email-routing-suppression.read",
  "email-security-dmarcreports.read",
  "email-sending.read",
];

const CACHE_PERFORMANCE_SCOPES = [
  "account-ssl-and-certificates.read",
  "cache-settings.read",
  "account-disable-esc.read",
  "zone-disable-esc.read",
  "ssl-and-certificates.read",
];

const ACCOUNT_BILLING_SCOPES = [
  "account-api-gateway.read",
  "account-custom-asset.read",
  "account-settings.read",
  "memberships.read",
  "notifications.read",
  "user-details.read",
];

const OTHER_SCOPES = ["artifacts.read", "resource-library.read", "resource-sharing.read", "openid"];

const DEFAULT_SCOPES = [
  ...DEVELOPER_PLATFORM_SCOPES,
  ...AI_SCOPES,
  ...DNS_AND_ZONE_SCOPES,
  ...APP_SECURITY_SCOPES,
  ...RULES_CONFIGURATION_SCOPES,
  ...ZERO_TRUST_SCOPES,
  ...ANALYTICS_LOGS_SCOPES,
  ...NETWORK_SERVICES_SCOPES,
  ...MEDIA_SCOPES,
  ...EMAIL_MESSAGING_SCOPES,
  ...CACHE_PERFORMANCE_SCOPES,
  ...ACCOUNT_BILLING_SCOPES,
  ...OTHER_SCOPES,
];

export async function startOAuth(request: Request, env: AppEnv) {
  const url = new URL(request.url);
  const oidcConfig = await getOidcConfig(env);
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const verifier = oidc.randomPKCECodeVerifier();
  const challenge = await oidc.calculatePKCECodeChallenge(verifier);
  const now = nowIso();
  await env.DB.prepare(
    "INSERT INTO oauth_transactions (state, code_verifier, nonce, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
  ).bind(state, verifier, nonce, now, addSeconds(new Date(), 600)).run();

  const redirectUri = `${url.origin}/api/oauth/callback`;
  const authUrl = oidc.buildAuthorizationUrl(oidcConfig, {
    redirect_uri: redirectUri,
    scope: DEFAULT_SCOPES.join(" "),
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    nonce,
    prompt: "login",
    max_age: "0",
  });
  return Response.redirect(authUrl.toString(), 302);
}

export async function completeOAuth(request: Request, env: AppEnv) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  if (!url.searchParams.get("code") || !state) return redirectWithError(url.origin, "missing_oauth_code");

  const transaction = await env.DB.prepare(
    "SELECT state, code_verifier as codeVerifier, nonce FROM oauth_transactions WHERE state = ? AND expires_at > ?",
  ).bind(state, nowIso()).first<{ state: string; codeVerifier: string; nonce: string }>();
  if (!transaction) return redirectWithError(url.origin, "invalid_oauth_state");
  await env.DB.prepare("DELETE FROM oauth_transactions WHERE state = ?").bind(state).run();

  try {
    const token = await exchangeCode(env, url, transaction);
    const identity = await identifyDashUser(token);
    const userId = await upsertUser(env, identity);
    const session = await createSession(env, userId);
    const accounts = await fetchAccounts(token.access_token);
    await replaceUserConnections(env, userId, accounts.map((account) => account.id));
    for (const account of accounts) {
      await upsertConnection(env, userId, account, token);
    }
    const headers = new Headers({ location: "/" });
    headers.append("set-cookie", sessionCookie(session));
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("oauth_callback_failed", { error: error instanceof Error ? error.message : "unknown" });
    console.error(error);
    return redirectWithError(url.origin, "oauth_exchange_failed");
  }
}

export async function listConnections(env: AppEnv, userId: string) {
  const rows = await env.DB.prepare(
    "SELECT id, user_id as userId, cloudflare_account_id as accountId, cloudflare_account_name as accountName, granted_scopes_json as scopesJson, token_expires_at as tokenExpiresAt FROM oauth_connections WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, cloudflare_account_name ASC",
  ).bind(userId).all<{ id: string; userId: string; accountId: string; accountName: string; scopesJson: string; tokenExpiresAt?: string }>();
  return rows.results.map((row) => ({
    id: row.id,
    userId: row.userId,
    accountId: row.accountId,
    accountName: row.accountName,
    scopes: JSON.parse(row.scopesJson) as string[],
    tokenExpiresAt: row.tokenExpiresAt,
  })) satisfies AccountConnection[];
}

async function replaceUserConnections(env: AppEnv, userId: string, accountIds: string[]) {
  const now = nowIso();
  if (!accountIds.length) {
    await env.DB.prepare("UPDATE oauth_connections SET deleted_at = ?, encrypted_access_token = '', encrypted_refresh_token = NULL WHERE user_id = ? AND deleted_at IS NULL")
      .bind(now, userId)
      .run();
    return;
  }

  const placeholders = accountIds.map(() => "?").join(", ");
  await env.DB.prepare(
    `UPDATE oauth_connections
     SET deleted_at = ?, encrypted_access_token = '', encrypted_refresh_token = NULL
     WHERE user_id = ? AND deleted_at IS NULL AND cloudflare_account_id NOT IN (${placeholders})`,
  ).bind(now, userId, ...accountIds).run();
}

export async function getConnectionForAccount(env: AppEnv, userId: string, accountId: string) {
  const row = await env.DB.prepare(
    "SELECT id, user_id as userId, cloudflare_account_id as accountId, cloudflare_account_name as accountName, granted_scopes_json as scopesJson, token_expires_at as tokenExpiresAt FROM oauth_connections WHERE user_id = ? AND cloudflare_account_id = ? AND deleted_at IS NULL",
  ).bind(userId, accountId).first<{ id: string; userId: string; accountId: string; accountName: string; scopesJson: string; tokenExpiresAt?: string }>();
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    accountId: row.accountId,
    accountName: row.accountName,
    scopes: JSON.parse(row.scopesJson) as string[],
    tokenExpiresAt: row.tokenExpiresAt,
  } satisfies AccountConnection;
}

export async function getAccessToken(env: AppEnv, connectionId: string) {
  const row = await env.DB.prepare(
    "SELECT encrypted_access_token as accessToken FROM oauth_connections WHERE id = ? AND deleted_at IS NULL",
  ).bind(connectionId).first<{ accessToken: string }>();
  if (!row) throw new Error("Connection not found");
  return decryptString(env.DOCTOR_TOKEN_ENCRYPTION_KEY, row.accessToken);
}

export async function disconnectAccount(env: AppEnv, userId: string, accountId: string) {
  await env.DB.prepare(
    "UPDATE oauth_connections SET deleted_at = ?, encrypted_access_token = '', encrypted_refresh_token = NULL WHERE user_id = ? AND cloudflare_account_id = ? AND deleted_at IS NULL",
  ).bind(nowIso(), userId, accountId).run();
}

async function exchangeCode(env: AppEnv, currentUrl: URL, transaction: { state: string; codeVerifier: string; nonce: string }) {
  const oidcConfig = await getOidcConfig(env);
  const tokens = await oidc.authorizationCodeGrant(oidcConfig, currentUrl, {
    pkceCodeVerifier: transaction.codeVerifier,
    expectedState: transaction.state,
    expectedNonce: transaction.nonce,
  });
  if (!tokens.access_token) throw new Error("OAuth token response did not include an access token");
  return tokens as TokenResponse;
}

function getOidcConfig(env: AppEnv) {
  return oidc.discovery(
    new URL(CLOUDFLARE_OIDC_URL),
    env.DOCTOR_OAUTH_CLIENT_ID,
    undefined,
    oidc.ClientSecretPost(env.DOCTOR_OAUTH_CLIENT_SECRET),
  );
}

async function fetchAccounts(accessToken: string) {
  const client = new CloudflareApiClient(accessToken);
  return client.list<CloudflareAccount>("/accounts");
}

async function identifyDashUser(token: TokenResponse): Promise<DashUserIdentity> {
  const claims = token.claims?.();
  if (claims?.sub) {
    return {
      cloudflareUserId: claims.sub,
      email: typeof claims.email === "string" ? claims.email : undefined,
      name: typeof claims.name === "string" ? claims.name : undefined,
    };
  }

  const client = new CloudflareApiClient(token.access_token);
  const user = (await client.get<CloudflareUser>("/user")).result;
  return {
    cloudflareUserId: user.id,
    email: user.email,
    name: [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username || user.email,
  };
}

async function upsertUser(env: AppEnv, identity: DashUserIdentity) {
  const now = nowIso();
  const existing = await env.DB.prepare("SELECT id FROM users WHERE cloudflare_user_id = ?").bind(identity.cloudflareUserId).first<{ id: string }>();
  if (existing) {
    await env.DB.prepare("UPDATE users SET email = ?, name = ?, updated_at = ?, last_login_at = ? WHERE id = ?")
      .bind(identity.email ?? null, identity.name ?? null, now, now, existing.id)
      .run();
    return existing.id;
  }
  const userId = newId("usr");
  await env.DB.prepare("INSERT INTO users (id, cloudflare_user_id, email, name, created_at, updated_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(userId, identity.cloudflareUserId, identity.email ?? null, identity.name ?? null, now, now, now)
    .run();
  return userId;
}

async function upsertConnection(env: AppEnv, userId: string, account: CloudflareAccount, token: TokenResponse) {
  const now = nowIso();
  const scopes = token.scope?.split(/\s+/).filter(Boolean) ?? DEFAULT_SCOPES;
  const expiresAt = token.expires_in ? addSeconds(new Date(), token.expires_in) : null;
  await env.DB.prepare(
    `INSERT INTO oauth_connections (id, user_id, provider, cloudflare_account_id, cloudflare_account_name, granted_scopes_json, encrypted_access_token, encrypted_refresh_token, token_expires_at, last_validated_at, created_at, updated_at)
     VALUES (?, ?, 'cloudflare', ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, provider, cloudflare_account_id) DO UPDATE SET
       cloudflare_account_name = excluded.cloudflare_account_name,
       granted_scopes_json = excluded.granted_scopes_json,
       encrypted_access_token = excluded.encrypted_access_token,
       encrypted_refresh_token = excluded.encrypted_refresh_token,
       token_expires_at = excluded.token_expires_at,
       last_validated_at = excluded.last_validated_at,
       updated_at = excluded.updated_at,
       deleted_at = NULL`,
  )
    .bind(
      newId("con"),
      userId,
      account.id,
      account.name,
      JSON.stringify(scopes),
      await encryptString(env.DOCTOR_TOKEN_ENCRYPTION_KEY, token.access_token),
      token.refresh_token ? await encryptString(env.DOCTOR_TOKEN_ENCRYPTION_KEY, token.refresh_token) : null,
      expiresAt,
      now,
      now,
      now,
    )
    .run();
}

function redirectWithError(origin: string, error: string) {
  return Response.redirect(`${origin}/login?error=${encodeURIComponent(error)}`, 302);
}
