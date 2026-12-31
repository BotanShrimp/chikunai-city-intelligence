-- Milestone 1: Initial D1 metadata schema
-- Store compact catalog metadata, indicator definitions, and active release pointers only.
-- Do NOT store large time-series or geospatial payloads in D1 (use R2 instead).

CREATE TABLE IF NOT EXISTS datasets (
  dataset_id TEXT PRIMARY KEY,
  theme_id TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('population', 'finance', 'economy', 'infrastructure', 'mobility', 'environment')),
  priority TEXT NOT NULL CHECK (priority IN ('P0', 'P1', 'P2')),
  dataset_name_ja TEXT NOT NULL,
  dataset_name_en TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('verified', 'supplementary', 'deferred', 'rejected')),
  publisher TEXT NOT NULL,
  portal_url TEXT NOT NULL,
  format TEXT NOT NULL,
  license_id TEXT NOT NULL,
  license_name TEXT NOT NULL,
  license_url TEXT NOT NULL,
  geography_level TEXT NOT NULL,
  period_type TEXT NOT NULL,
  available_period TEXT NOT NULL,
  update_cadence TEXT NOT NULL,
  source_last_updated TEXT NOT NULL,
  unit TEXT NOT NULL,
  accounting_scope TEXT,
  definition_ja TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_datasets_domain ON datasets (domain);
CREATE INDEX IF NOT EXISTS idx_datasets_status ON datasets (status);

CREATE TABLE IF NOT EXISTS indicators (
  indicator_id TEXT PRIMARY KEY,
  domain TEXT NOT NULL CHECK (domain IN ('population', 'finance', 'economy', 'infrastructure', 'mobility', 'environment')),
  display_name_ja TEXT NOT NULL,
  display_name_en TEXT NOT NULL,
  definition_ja TEXT NOT NULL,
  numerator_ja TEXT,
  denominator_ja TEXT,
  unit TEXT NOT NULL,
  geography_grain TEXT NOT NULL,
  time_grain TEXT NOT NULL,
  source_dataset_ids TEXT NOT NULL,
  calculation_method_ja TEXT NOT NULL,
  limitations_ja TEXT NOT NULL,
  last_verified_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_indicators_domain ON indicators (domain);

CREATE TABLE IF NOT EXISTS releases (
  release_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('staging', 'active', 'archived', 'failed')),
  manifest_path TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  published_at TEXT,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_releases_status ON releases (status);
