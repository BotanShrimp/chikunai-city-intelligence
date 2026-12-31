-- Additive: the existing single-site API keeps using releases and release_files.
CREATE TABLE domain_releases (
  geography TEXT NOT NULL,
  domain TEXT NOT NULL,
  release_id TEXT NOT NULL,
  manifest_digest TEXT NOT NULL,
  PRIMARY KEY (geography, domain, release_id)
);

CREATE TABLE domain_files (
  geography TEXT NOT NULL,
  domain TEXT NOT NULL,
  release_id TEXT NOT NULL,
  path TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  digest TEXT NOT NULL,
  PRIMARY KEY (geography, domain, release_id, path),
  FOREIGN KEY (geography, domain, release_id)
    REFERENCES domain_releases(geography, domain, release_id)
);

CREATE TABLE snapshots (
  geography TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  manifest_digest TEXT NOT NULL,
  PRIMARY KEY (geography, snapshot_id)
);

CREATE TABLE snapshot_releases (
  geography TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  release_id TEXT NOT NULL,
  PRIMARY KEY (geography, snapshot_id, domain),
  FOREIGN KEY (geography, snapshot_id) REFERENCES snapshots(geography, snapshot_id),
  FOREIGN KEY (geography, domain, release_id)
    REFERENCES domain_releases(geography, domain, release_id)
);

-- Appending a revision also records rollbacks. Concurrent writers compete for the same key.
CREATE TABLE snapshot_history (
  geography TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  snapshot_id TEXT NOT NULL,
  activated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (geography, revision),
  FOREIGN KEY (geography, snapshot_id) REFERENCES snapshots(geography, snapshot_id)
);

CREATE VIEW current_snapshots AS
SELECT h.geography, h.revision, h.snapshot_id
FROM snapshot_history h
WHERE h.revision = (SELECT MAX(revision) FROM snapshot_history WHERE geography = h.geography);

CREATE VIEW snapshot_files AS
SELECT s.geography, s.snapshot_id, s.domain, s.release_id, f.path, f.object_key, f.digest
FROM snapshot_releases s
JOIN domain_files f USING (geography, domain, release_id);
