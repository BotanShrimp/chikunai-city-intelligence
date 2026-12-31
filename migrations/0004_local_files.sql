CREATE TABLE release_files (
 release_id TEXT NOT NULL REFERENCES releases(release_id),
 geography TEXT NOT NULL,
 path TEXT NOT NULL,
 object_key TEXT NOT NULL UNIQUE,
 digest TEXT NOT NULL,
 PRIMARY KEY (release_id, geography, path)
);
CREATE UNIQUE INDEX one_current_yokohama ON releases(status) WHERE status='active';
