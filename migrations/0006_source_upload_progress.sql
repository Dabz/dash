ALTER TABLE application_source_uploads ADD COLUMN progress_percent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE application_source_uploads ADD COLUMN current_step TEXT;
