import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const secret = loadSecret("DOCTOR_TOKEN_ENCRYPTION_KEY");
if (!secret) {
  console.error("Missing DOCTOR_TOKEN_ENCRYPTION_KEY in .dev.vars, .env, or process.env");
  process.exit(1);
}

const rows = queryLocalD1(`
  SELECT
    id,
    user_id,
    cloudflare_account_id,
    cloudflare_account_name,
    granted_scopes_json,
    encrypted_access_token,
    encrypted_refresh_token,
    token_expires_at,
    last_validated_at,
    created_at,
    updated_at,
    deleted_at
  FROM oauth_connections
  ORDER BY updated_at DESC
`);

const report = await Promise.all(rows.map(async (row) => {
  const accessTokenHealth = await tokenHealth(secret, row.encrypted_access_token);
  const refreshTokenHealth = await tokenHealth(secret, row.encrypted_refresh_token);
  return {
    connectionId: row.id,
    userId: row.user_id,
    accountId: row.cloudflare_account_id,
    accountName: row.cloudflare_account_name,
    active: !row.deleted_at,
    deletedAt: row.deleted_at ?? null,
    tokenExpiresAt: row.token_expires_at ?? null,
    lastValidatedAt: row.last_validated_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    scopes: safeJson(row.granted_scopes_json, []),
    accessToken: accessTokenHealth,
    refreshToken: refreshTokenHealth,
  };
}));

console.log(JSON.stringify({ tokenValuesPrinted: false, connections: report }, null, 2));

function queryLocalD1(sql) {
  const output = execFileSync("npx", ["wrangler", "d1", "execute", "dashdoctor", "--local", "--json", "--command", sql], {
    cwd: resolve(import.meta.dirname, ".."),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const parsed = JSON.parse(output);
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  return first?.results ?? first?.result?.[0]?.results ?? [];
}

async function tokenHealth(keyMaterial, encryptedValue) {
  if (!encryptedValue) return { present: false, decrypts: false, length: 0, error: null };
  try {
    const value = await decryptString(keyMaterial, encryptedValue);
    return { present: true, decrypts: true, length: value.length, value: value, prefix: value.slice(0, 3), suffix: value.slice(-3), error: null };
  } catch (error) {
    return { present: true, decrypts: false, length: 0, error: error instanceof Error ? error.message : "unknown" };
  }
}

async function decryptString(keyMaterial, value) {
  const [ivEncoded, dataEncoded] = value.split(".");
  if (!ivEncoded || !dataEncoded) throw new Error("Invalid encrypted payload");
  const key = await importAesKey(keyMaterial);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64UrlDecode(ivEncoded) },
    key,
    base64UrlDecode(dataEncoded),
  );
  return new TextDecoder().decode(decrypted);
}

async function importAesKey(keyMaterial) {
  const raw = keyMaterial.length >= 43 ? base64UrlDecode(keyMaterial) : new TextEncoder().encode(keyMaterial.padEnd(32, "0").slice(0, 32));
  const bytes = raw.byteLength === 32 ? raw : new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["decrypt"]);
}

function base64UrlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function loadSecret(name) {
  if (process.env[name]) return process.env[name];
  for (const file of [".dev.vars", ".env"]) {
    const path = resolve(import.meta.dirname, "..", file);
    if (!existsSync(path)) continue;
    const parsed = parseDotenv(readFileSync(path, "utf8"));
    if (parsed[name]) return parsed[name];
  }
  return undefined;
}

function parseDotenv(contents) {
  const result = {};
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index < 1) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function safeJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
