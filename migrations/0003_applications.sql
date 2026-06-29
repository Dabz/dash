CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  cloudflare_account_id TEXT NOT NULL,
  name TEXT NOT NULL,
  primary_worker_name TEXT NOT NULL,
  graph_json TEXT NOT NULL,
  discovery_confidence TEXT NOT NULL,
  manual_override_json TEXT NOT NULL DEFAULT '{}',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(cloudflare_account_id, primary_worker_name)
);

CREATE TABLE IF NOT EXISTS application_resources (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id),
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  resource_name TEXT NOT NULL,
  binding_name TEXT,
  relationship_confidence TEXT NOT NULL,
  discovered_by TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE(application_id, resource_type, resource_id, binding_name)
);

CREATE TABLE IF NOT EXISTS finding_states (
  id TEXT PRIMARY KEY,
  cloudflare_account_id TEXT NOT NULL,
  application_id TEXT,
  resource_id TEXT,
  fingerprint TEXT NOT NULL,
  state TEXT NOT NULL,
  reason TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(cloudflare_account_id, application_id, resource_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_applications_account ON applications(cloudflare_account_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_application_resources_application ON application_resources(application_id);
CREATE INDEX IF NOT EXISTS idx_finding_states_account ON finding_states(cloudflare_account_id, state);
