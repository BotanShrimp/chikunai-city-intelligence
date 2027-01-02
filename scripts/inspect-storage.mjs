import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
const targets = JSON.parse(readFileSync("ops/targets.json", "utf8"));
const dbName = "chikunai-ci-db";
const bucket = "chikunai-ci-data";
function check(valid, message) {
  if (!valid) throw new Error(message);
}

async function read(path, label, sql) {
  const res = await fetch("https://api.cloudflare.com/client/v4/accounts/" + account + "/" + path, {
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    ...(sql ? { method: "POST", body: JSON.stringify({ sql }) } : {}),
  });
  check(res.ok, label + " HTTP " + res.status);
  return res;
}
async function api(path, label, sql) {
  const body = await (await read(path, label, sql)).json();
  check(body.success, label + " failed");
  return body.result;
}

async function inspectData() {
  const dbs = await api("d1/database?name=" + dbName, "D1 lookup");
  const db = dbs.filter((d) => d.name === dbName);
  check(db.length === 1 && /^[a-f0-9-]{36}$/.test(db[0].uuid), "Unexpected D1 identity");
  const sql = `SELECT c.snapshot_id AS release_id,s.manifest_digest,f.release_id AS version,f.domain,f.path,f.object_key,f.digest
 FROM current_snapshots c JOIN snapshots s USING(geography,snapshot_id)
 JOIN snapshot_files f USING(geography,snapshot_id)
 WHERE c.geography='jp-141003' ORDER BY f.path`;
  const [query] = await api("d1/database/" + db[0].uuid + "/query", "D1 SELECT", sql);
  const rows = query.results;
  check(
    query.success &&
      query.meta.rows_written === 0 &&
      rows.length ===
        (rows.some((row) => row.path === "population/population_dynamics.json") ? 7 : 6),
    "Unexpected publication state",
  );
  const id = rows[0].release_id;
  check(/^\d{8}T\d{6}Z-[a-f0-9]{8}$/.test(id), "Invalid release");
  console.log(dbName, "SELECT OK", id, rows.length, "files");
  const object = async (key) =>
    Buffer.from(
      await (await read("r2/buckets/" + bucket + "/objects/" + key, "R2 GET")).arrayBuffer(),
    );
  const bytes = await object("snapshots/jp-14/jp-141003/" + id + "/publication.json");
  check(
    createHash("sha256").update(bytes).digest("hex") === rows[0].manifest_digest,
    "Snapshot digest mismatch",
  );
  const manifest = JSON.parse(bytes);
  check(
    manifest.geography === "jp-141003" &&
      manifest.release_id === id &&
      manifest.datasets.length === rows.length &&
      manifest.schema_version === "2.0" &&
      manifest.municipality_code === "141003" &&
      manifest.is_fixture === false &&
      !("publication" in manifest),
    "Unexpected manifest",
  );
  for (const row of rows) {
    const entry = manifest.datasets.find((d) => d.path === row.path);
    check(
      entry &&
        entry.release_id === row.version &&
        entry.domain === row.domain &&
        /^\d{8}T\d{6}Z-[a-f0-9]{8}$/.test(row.version) &&
        row.path.startsWith(row.domain + "/") &&
        /^(population|finance)\/[a-z0-9_]+\.json$/.test(row.path) &&
        row.object_key ===
          `releases/jp-14/jp-141003/${row.domain}/${row.version}/${row.path.split("/")[1]}` &&
        row.digest === entry.sha256,
      "Invalid file index",
    );
    const bytes = await object(row.object_key);
    check(
      bytes.length === entry.size_bytes &&
        createHash("sha256").update(bytes).digest("hex") === row.digest,
      "R2 integrity error",
    );
  }
  console.log(bucket, "GET OK: snapshot and verified files");
}
async function inspectBindings() {
  for (const [name, config] of Object.entries(targets)) {
    check(/^chikunai-(city|portal)-worker$/.test(config.name), "Unexpected Worker");
    const settings = await api("workers/scripts/" + config.name + "/settings", "Worker settings");
    const bindings = settings.bindings.filter((b) => ["d1", "r2_bucket"].includes(b.type));
    if (name === "portal") check(bindings.length === 0, "Unexpected Portal storage");
    else
      check(
        bindings.length === 2 &&
          bindings.some(
            (b) =>
              b.type === "d1" && b.name === "DB" && b.id === config.d1_databases[0].database_id,
          ) &&
          bindings.some(
            (b) =>
              b.type === "r2_bucket" &&
              b.name === "DATA_BUCKET" &&
              b.bucket_name === config.r2_buckets[0].bucket_name,
          ),
        "Worker binding mismatch",
      );
    console.log(name, "binding check OK");
  }
}
try {
  check(/^[a-f0-9]{32}$/.test(account ?? "") && token, "Missing Cloudflare settings");
  const mode = process.argv[2];
  check(mode === "data" || mode === "bindings", "Unknown check");
  if (mode === "data") await inspectData();
  else await inspectBindings();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
