CREATE TABLE IF NOT EXISTS application_source_uploads (
  id TEXT PRIMARY KEY,
  cloudflare_account_id TEXT NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id),
  status TEXT NOT NULL,
  file_name TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  files_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_audit_findings (
  id TEXT PRIMARY KEY,
  source_upload_id TEXT NOT NULL REFERENCES application_source_uploads(id),
  application_id TEXT NOT NULL REFERENCES applications(id),
  severity TEXT NOT NULL,
  category TEXT NOT NULL,
  file_path TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  recommendation TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_source_uploads_application ON application_source_uploads(application_id, created_at);
CREATE INDEX IF NOT EXISTS idx_source_findings_upload ON source_audit_findings(source_upload_id);
