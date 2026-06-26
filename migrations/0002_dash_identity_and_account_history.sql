ALTER TABLE users ADD COLUMN cloudflare_user_id TEXT;
ALTER TABLE users ADD COLUMN email TEXT;
ALTER TABLE users ADD COLUMN name TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_cloudflare_user_id ON users(cloudflare_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_runs_account_shared ON audit_runs(cloudflare_account_id, created_at);
