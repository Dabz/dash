CREATE TABLE IF NOT EXISTS worker_source_snapshots (
  id TEXT PRIMARY KEY,
  cloudflare_account_id TEXT NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id),
  worker_name TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  files_count INTEGER NOT NULL DEFAULT 0,
  script_size_bytes INTEGER,
  content_type TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_worker_source_snapshots_account ON worker_source_snapshots(cloudflare_account_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_worker_source_snapshots_application ON worker_source_snapshots(application_id, updated_at);
