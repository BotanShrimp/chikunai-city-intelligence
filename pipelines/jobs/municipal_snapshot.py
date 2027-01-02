"""Publish immutable domain objects and one municipal snapshot."""

import hashlib
import json
from dataclasses import dataclass

from pipelines.common.adapters import Adapter
from pipelines.jobs.release_monitor import encode, record_history
from pipelines.sources.kanagawa.registry import LEGACY_PATHS, YOKOHAMA
from pipelines.validation.release import check_id, require, verify_bytes


def query(sql, *params):
    return {"sql": sql, "params": list(params)}


def owns(data, adapter):
    code = adapter.geography_id.removeprefix("jp-")
    return data.get("municipality_code") == code


def digest(blob):
    return hashlib.sha256(blob).hexdigest()


def snapshot_key(rid, adapter=YOKOHAMA):
    return f"snapshots/{adapter.geography_id[:5]}/{adapter.geography_id}/{rid}/publication.json"


def prefix(domain, version, adapter=YOKOHAMA):
    return f"releases/{adapter.geography_id[:5]}/{adapter.geography_id}/{domain}/{version}/"


def checked_manifest(store, key, expected):
    blob = store.read(key)
    require(blob and digest(blob) == expected, f"Invalid municipal manifest: {key}")
    return json.loads(blob)


@dataclass
class Baseline:
    revision: int
    versions: dict
    entries: dict
    manifest: dict | None = None
    files: dict | None = None


def active(store, adapter=YOKOHAMA, *, allow_empty=False):
    rows = store.sql(
        query("SELECT snapshot_id FROM current_snapshots WHERE geography=?", adapter.geography_id)
    )
    if allow_empty and not rows:
        require(
            not store.sql(
                query(
                    "SELECT snapshot_id FROM snapshots WHERE geography=? LIMIT 1",
                    adapter.geography_id,
                )
            ),
            "Missing municipal pointer",
        )
        return None
    require(len(rows) == 1, "Missing municipal pointer")
    rid = rows[0]["snapshot_id"]
    check_id(rid)
    return rid


def verify_snapshot(store, rid, *, historical=False, adapter=YOKOHAMA):
    check_id(rid)
    current = store.sql(
        query(
            """SELECT c.revision,s.manifest_digest FROM snapshot_history c
        JOIN snapshots s USING(geography,snapshot_id)
        WHERE c.geography=? AND c.snapshot_id=?
          AND (?=1 OR c.revision=(SELECT MAX(revision) FROM snapshot_history
                                  WHERE geography=c.geography))
        ORDER BY c.revision DESC LIMIT 1""",
            adapter.geography_id,
            rid,
            int(historical),
        )
    )
    require(len(current) == 1, "Missing published snapshot")
    manifest = checked_manifest(store, snapshot_key(rid, adapter), current[0]["manifest_digest"])
    require(
        manifest["release_id"] == rid
        and manifest.get("schema_version") == "2.0"
        and manifest.get("geography") == adapter.geography_id
        and manifest.get("municipality_code") == adapter.geography_id.removeprefix("jp-")
        and "publication" not in manifest
        and isinstance(manifest.get("history"), list)
        and manifest["is_fixture"] is False
        and bool(manifest["generated_at"]),
        "Invalid publication",
    )
    files = {}
    parts = store.sql(
        query(
            """SELECT domain,release_id,manifest_digest FROM snapshot_releases
        JOIN domain_releases USING(geography,domain,release_id)
        WHERE geography=? AND snapshot_id=? ORDER BY domain""",
            adapter.geography_id,
            rid,
        )
    )
    require(
        [r["domain"] for r in parts] == sorted(adapter.builders), "Incomplete municipal snapshot"
    )
    versions = {}
    entries = {}
    expected_files = []
    datasets = []
    old = {e["path"]: e for e in manifest["datasets"]}
    require(
        (
            old.keys() == adapter.datasets.keys()
            or (adapter is YOKOHAMA and old.keys() == LEGACY_PATHS)
        )
        and len(manifest["datasets"]) == len(old),
        "Invalid publication paths",
    )
    for part in parts:
        domain, version = part["domain"], part["release_id"]
        check_id(version)
        versions[domain] = version
        root = prefix(domain, version, adapter)
        domain_manifest = checked_manifest(store, root + "manifest.json", part["manifest_digest"])
        entries[domain] = domain_manifest["datasets"]
        require(
            domain_manifest
            == dict(
                geography=adapter.geography_id,
                domain=domain,
                release_id=version,
                datasets=entries[domain],
            ),
            "Wrong domain owner",
        )
        for entry in entries[domain]:
            path = entry["path"]
            require(
                path in adapter.datasets
                and path.startswith(domain + "/")
                and entry["domain"] == domain
                and entry["status"] == "published",
                "Invalid domain file",
            )
            key = root + path.split("/")[1]
            blob = store.read(key)
            require(blob, f"Missing {key}")
            verify_bytes(blob, entry)
            payload = json.loads(blob)
            require(
                payload["release_id"] == version
                and owns(payload, adapter)
                and payload["dataset_id"] == entry["dataset_id"],
                "Invalid municipal data",
            )
            expected_files.append(dict(path=path, object_key=key, digest=digest(blob)))
            datasets.append({**entry, "release_id": version})
            files[path] = blob
            require(
                old[path] == {**entry, "release_id": version},
                f"Municipal data mismatch: {path}",
            )
    require(
        sorted(d["path"] for d in datasets) == sorted(old)
        and sorted(manifest["datasets"], key=lambda e: e["path"])
        == sorted(datasets, key=lambda e: e["path"]),
        "Snapshot manifest mismatch",
    )
    rows = store.sql(
        query(
            """SELECT path,object_key,digest FROM snapshot_files
        WHERE geography=? AND snapshot_id=? ORDER BY path""",
            adapter.geography_id,
            rid,
        )
    )
    require(rows == sorted(expected_files, key=lambda f: f["path"]), "Snapshot index mismatch")
    if not historical:
        require(active(store, adapter) == rid, "Active release changed")
    revision = current[0]["revision"]
    require(isinstance(revision, int) and revision > 0, "Invalid snapshot revision")
    print(
        f"Verified {adapter.geography_id}: {rid}, revision {revision}, domains {versions}",
        flush=True,
    )
    return Baseline(revision, versions, entries, manifest, files)


@dataclass
class Publication:
    objects: dict
    statements: list
    revision: int

    adapter: Adapter = YOKOHAMA

    def commit(self, store, rid, old):
        check_id(rid)
        if old is not None:
            check_id(old)
        geo = self.adapter.geography_id
        if old is None:
            require(self.revision == 1, "Invalid initial revision")
            store.batch(
                [
                    *self.statements,
                    query(
                        "INSERT INTO snapshot_history(geography,revision,snapshot_id) "
                        "VALUES (?,?,?)",
                        geo,
                        self.revision,
                        rid,
                    ),
                ]
            )
            return
        activate = query(
            """INSERT INTO snapshot_history(geography,revision,snapshot_id)
            VALUES (?, ?, (SELECT ? FROM current_snapshots WHERE geography=?
                AND revision=? AND snapshot_id=?))""",
            geo,
            self.revision,
            rid,
            geo,
            self.revision - 1,
            old,
        )
        store.batch([*self.statements, activate])


def prepare(release, baseline, changed, *, adapter=YOKOHAMA):
    geo = adapter.geography_id
    require(set(changed) <= adapter.builders.keys(), "Unknown domain")
    require(
        baseline.revision > 0 or set(changed) == set(adapter.builders),
        "Incomplete first publication",
    )
    if baseline.manifest:
        require(owns(baseline.manifest, adapter), "Wrong baseline owner")
    rid, _, objects, _ = release
    check_id(rid)
    root = f"releases/{rid}/"
    manifest = json.loads(objects[root + "manifest.json"])
    require(
        manifest["release_id"] == rid
        and owns(manifest, adapter)
        and manifest["is_fixture"] is False
        and sorted(d["path"] for d in manifest["datasets"])
        == sorted(p for p in adapter.datasets if p.split("/")[0] in changed),
        "Invalid publication",
    )
    writes = {}
    statements = []
    datasets = []
    versions = {}
    for domain in sorted(adapter.builders):
        if domain in changed:
            version = rid
            entries = [e for e in manifest["datasets"] if e["path"].startswith(domain + "/")]
            folder = prefix(domain, rid, adapter)
            part = encode(
                dict(
                    geography=adapter.geography_id, domain=domain, release_id=rid, datasets=entries
                )
            )
            statements.append(
                query(
                    "INSERT INTO domain_releases VALUES (?,?,?,?)", geo, domain, rid, digest(part)
                )
            )
            for entry in entries:
                path = entry["path"]
                blob = objects[root + path]
                verify_bytes(blob, entry)
                key = folder + path.split("/")[1]
                writes[key] = blob
                payload = json.loads(blob)
                require(
                    owns(payload, adapter)
                    and payload["release_id"] == rid
                    and payload["dataset_id"] == entry["dataset_id"],
                    "Wrong data owner",
                )
                statements.append(
                    query(
                        "INSERT INTO domain_files VALUES (?,?,?,?,?,?)",
                        geo,
                        domain,
                        rid,
                        path,
                        key,
                        digest(blob),
                    )
                )
            writes[folder + "manifest.json"] = part
        else:
            version = baseline.versions[domain]
            entries = baseline.entries[domain]
        versions[domain] = version
        datasets.extend({**e, "release_id": version} for e in entries)
    flat = dict(
        schema_version="2.0",
        geography=geo,
        municipality_code=geo.removeprefix("jp-"),
        release_id=rid,
        generated_at=manifest["generated_at"],
        is_fixture=False,
        datasets=datasets,
        history=[],
    )
    if baseline.manifest:
        flat["history"] = record_history(baseline.manifest, flat)
    snapshot = encode(flat)
    writes[snapshot_key(rid, adapter)] = snapshot
    statements.append(query("INSERT INTO snapshots VALUES (?,?,?)", geo, rid, digest(snapshot)))
    for domain, version in versions.items():
        statements.append(
            query("INSERT INTO snapshot_releases VALUES (?,?,?,?)", geo, rid, domain, version)
        )
    return Publication(writes, statements, baseline.revision + 1, adapter)
