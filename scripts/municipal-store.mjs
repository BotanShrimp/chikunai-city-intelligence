import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (value) => Buffer.from(JSON.stringify(value));
const version = /^\d{8}T\d{6}Z-[a-f0-9]{8}$/;

async function verifyObject(bucket, key, bytes, create) {
  if (create) {
    await bucket.put(key, bytes, {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
  }
  const stored = await bucket.get(key);
  assert(
    stored &&
      stored.size === bytes.length &&
      digest(Buffer.from(await stored.arrayBuffer())) === digest(bytes),
    "Missing or inconsistent object: " + key,
  );
}

// Resolve published snapshots through D1 only. Uncommitted uploads have no mapping.
export async function resolveFile(db, geography, snapshot, path) {
  return db
    .prepare(
      `SELECT object_key, digest FROM snapshot_files
        WHERE geography=? AND snapshot_id=? AND path=?
          AND object_key='releases/' || substr(geography, 1, 5) || '/' || geography || '/' || domain || '/' ||
              release_id || '/' || substr(path,length(domain)+2)`,
    )
    .bind(geography, snapshot, path)
    .first();
}

// loadVerified rechecks source permissions and content, including inherited releases.
export function municipalStore({ DB, DATA_BUCKET }, site, loadVerified, metadata) {
  const geo = site.geographyId;
  assert.match(geo, /^jp-\d{6}$/);
  const query = (sql, ...args) => DB.prepare(sql).bind(geo, ...args);
  const current = () =>
    query("SELECT revision, snapshot_id FROM current_snapshots WHERE geography=?").first();

  async function domainVersion(domain, id, statements) {
    assert.match(id, version);
    const files = await loadVerified(geo, domain, id);
    assert(files.length > 0, "Empty domain");
    const prefix = "releases/" + geo.slice(0, 5) + "/" + geo + "/" + domain + "/" + id + "/";
    const manifest = {
      geography: geo,
      domain,
      release_id: id,
      datasets: files.map((f) => f.entry),
    };
    const bytes = json(manifest);
    const hash = digest(bytes);
    const existing = await query(
      "SELECT manifest_digest FROM domain_releases WHERE geography=? AND domain=? AND release_id=?",
      domain,
      id,
    ).first();
    const create = !existing && !!statements;
    if (create) {
      statements.push(query("INSERT INTO domain_releases VALUES (?,?,?,?)", domain, id, hash));
    } else assert.equal(existing?.manifest_digest, hash, "Unknown or changed domain release");
    const index = [];
    for (const { entry, bytes: body } of files) {
      assert.equal(entry.domain, domain);
      assert.match(entry.path, /^(population|finance)\/[a-z0-9_]+\.json$/);
      assert(entry.path.startsWith(domain + "/"));
      assert.equal(entry.status, "published");
      assert(Object.values(site.series).includes(entry.dataset_id), "Unregistered dataset");
      assert.equal(body.length, entry.size_bytes);
      assert.equal(digest(body), entry.sha256);
      const data = JSON.parse(body);
      assert.equal(data.municipality_code, geo.slice(3), "Wrong municipality");
      assert.equal(data.dataset_id, entry.dataset_id);
      assert.equal(data.release_id, id);
      const key = prefix + entry.path.split("/")[1];
      await verifyObject(DATA_BUCKET, key, body, create);
      index.push({ path: entry.path, object_key: key, digest: entry.sha256 });
      if (create)
        statements.push(
          query(
            "INSERT INTO domain_files VALUES (?,?,?,?,?,?)",
            domain,
            id,
            entry.path,
            key,
            entry.sha256,
          ),
        );
    }
    if (!create) {
      const { results } = await query(
        "SELECT path,object_key,digest FROM domain_files WHERE geography=? AND domain=? AND release_id=? ORDER BY path",
        domain,
        id,
      ).all();
      assert.deepEqual(
        results,
        index.sort((a, b) => (a.path < b.path ? -1 : 1)),
      );
    }
    await verifyObject(DATA_BUCKET, prefix + "manifest.json", bytes, create);
    return manifest;
  }

  async function readSnapshot(id) {
    const row = await query(
      "SELECT manifest_digest FROM snapshots WHERE geography=? AND snapshot_id=?",
      id,
    ).first();
    const object = await DATA_BUCKET.get(
      "snapshots/" + geo.slice(0, 5) + "/" + geo + "/" + id + "/publication.json",
    );
    assert(row && object, "Missing snapshot");
    const bytes = Buffer.from(await object.arrayBuffer());
    assert.equal(digest(bytes), row.manifest_digest, "Snapshot digest mismatch");
    const manifest = JSON.parse(bytes);
    assert.equal(manifest.schema_version, "2.0", "Unsupported snapshot schema");
    assert.equal(manifest.geography, geo);
    assert.equal(manifest.municipality_code, geo.slice(3));
    assert.equal(manifest.release_id, id);
    assert.equal(manifest.is_fixture, false);
    assert(!("publication" in manifest) && Array.isArray(manifest.history));
    return manifest;
  }

  async function snapshot(id, releases, statements) {
    assert.match(id, version);
    const datasets = [];
    const domains = Object.keys(releases).sort();
    for (const domain of domains) {
      assert(["population", "finance"].includes(domain));
      const part = await domainVersion(domain, releases[domain], statements);
      datasets.push(...part.datasets.map((entry) => ({ ...entry, release_id: part.release_id })));
    }
    assert(datasets.length > 0);
    assert.deepEqual(
      datasets.map((d) => d.dataset_id).sort(),
      Object.values(site.series)
        .filter(
          (id) =>
            statements || id !== site.series.dynamics || datasets.some((d) => d.dataset_id === id),
        )
        .sort(),
      "Incomplete snapshot",
    );
    const key = "snapshots/" + geo.slice(0, 5) + "/" + geo + "/" + id + "/publication.json";
    const stamp =
      id.slice(0, 8).replace(/^(....)(..)(..)$/, "$1-$2-$3") +
      "T" +
      id.slice(9, 15).replace(/^(..)(..)(..)$/, "$1:$2:$3") +
      "Z";
    const base = {
      schema_version: "2.0",
      geography: geo,
      municipality_code: geo.slice(3),
      release_id: id,
      generated_at: metadata?.(id)?.generated_at ?? stamp,
      is_fixture: false,
      datasets,
    };
    let bytes;
    if (statements) {
      const previous = await current();
      let history = [];
      if (previous) {
        const before = await readSnapshot(previous.snapshot_id);
        const prior = new Map(before.datasets.map((entry) => [entry.path, entry]));
        const changes = [];
        for (const entry of datasets) {
          const old = prior.get(entry.path) ?? { period: null, row_count: 0 };
          const sources = new Map((old.source_files ?? []).map((s) => [s.url, s.sha256]));
          const fresh = new Map((entry.source_files ?? []).map((s) => [s.url, s.sha256]));
          const files_changed = [...new Set([...sources.keys(), ...fresh.keys()])].filter(
            (url) => sources.get(url) !== fresh.get(url),
          ).length;
          if (files_changed || old.period !== entry.period || old.row_count !== entry.row_count)
            changes.push({
              path: entry.path,
              before: old.period,
              after: entry.period,
              files_changed,
              row_delta: entry.row_count - old.row_count,
            });
        }
        history = [
          { release_id: id, generated_at: base.generated_at, previous: before.release_id, changes },
          ...before.history.slice(0, 19),
        ];
      }
      bytes = json({ ...base, history });
    } else {
      const stored = await readSnapshot(id);
      const { history, ...actual } = stored;
      assert(Array.isArray(history));
      assert.deepEqual(actual, base, "Snapshot mismatch");
      bytes = json(stored);
    }
    const hash = digest(bytes);
    if (statements) {
      statements.push(query("INSERT INTO snapshots VALUES (?,?,?)", id, hash));
      for (const domain of domains)
        statements.push(
          query("INSERT INTO snapshot_releases VALUES (?,?,?,?)", id, domain, releases[domain]),
        );
    } else {
      const row = await query(
        "SELECT manifest_digest FROM snapshots WHERE geography=? AND snapshot_id=?",
        id,
      ).first();
      assert.equal(row?.manifest_digest, hash, "Snapshot mismatch");
    }
    await verifyObject(DATA_BUCKET, key, bytes, !!statements);
  }

  async function versions(id) {
    const { results } = await query(
      "SELECT domain, release_id FROM snapshot_releases WHERE geography=? AND snapshot_id=?",
      id,
    ).all();
    assert(results.length, "Unknown snapshot");
    return Object.fromEntries(results.map((r) => [r.domain, r.release_id]));
  }

  async function activate(expected, id, changes) {
    assert.match(id, version);
    assert.deepEqual(await current(), expected, "Publication conflict");
    const statements = [];
    if (changes) {
      assert(
        Object.keys(changes).every((d) => d === "population" || d === "finance"),
        "Invalid domain",
      );
      const previous = expected ? await versions(expected.snapshot_id) : {};
      assert(
        Object.keys(changes).some((d) => changes[d] !== previous[d]),
        "No changed release",
      );
      await snapshot(id, { ...previous, ...changes }, statements);
    } else {
      assert(expected && id !== expected.snapshot_id, "Invalid restore");
      await snapshot(id, await versions(id));
    }
    // D1 rolls back the entire batch on a duplicate revision, including a stale first publish.
    const revision = (expected?.revision ?? 0) + 1;
    statements.push(
      query(
        "INSERT INTO snapshot_history(geography,revision,snapshot_id) VALUES (?,?,?)",
        revision,
        id,
      ),
    );
    await DB.batch(statements);
    return { revision, snapshot_id: id };
  }
  return {
    current,
    publish: (expected, id, changes) => {
      assert(changes);
      return activate(expected, id, changes);
    },
    restore: (expected, id) => activate(expected, id, null),
    verify: async (id) => snapshot(id, await versions(id)),
  };
}
