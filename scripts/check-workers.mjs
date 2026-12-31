import { sites, portalHost } from "@chikunai/domain";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const targets = json("ops/targets.json");
assert.deepEqual(Object.keys(targets), ["municipality", "portal"]);
for (const [app, target] of Object.entries(targets)) {
  const city = app === "municipality";
  const dir = "apps/" + app + "/dist/server/";
  const built = json(dir + "wrangler.json");
  assert.equal(built.name, "chikunai-" + app + "-local");
  assert.equal(built.main, "entry.mjs");
  assert.equal(built.no_bundle, true);
  assert.deepEqual(built.vars, {});
  assert.deepEqual(built.assets, {
    binding: "ASSETS",
    directory: "../client",
    run_worker_first: true,
  });
  assert.equal(target.name, city ? "chikunai-city-worker" : "chikunai-portal-worker");
  assert.deepEqual(
    target.routes,
    (city ? [...sites.map((s) => s.hostname), "kanagawa.chikunai.jp"] : [portalHost]).map(
      (pattern) => ({
        pattern,
        custom_domain: true,
      }),
    ),
  );
  assert.equal(target.workers_dev, false);
  // Local browser suites exercise many pages from one IP within a minute.
  // Keep the production binding and its threshold explicit; never deploy the local limit.
  assert.deepEqual(
    target.ratelimits,
    city
      ? [{ name: "READ_LIMIT", namespace_id: "141001", simple: { limit: 120, period: 60 } }]
      : undefined,
  );
  assert.deepEqual(
    built.ratelimits,
    city
      ? [{ name: "READ_LIMIT", namespace_id: "141002", simple: { limit: 1000, period: 60 } }]
      : [],
  );
  assert.deepEqual(
    (target.d1_databases ?? []).map((d) => d.binding),
    city ? ["DB"] : [],
  );
  assert.deepEqual(
    (target.r2_buckets ?? []).map((d) => d.binding),
    city ? ["DATA_BUCKET"] : [],
  );
  if (city) {
    assert.equal(target.d1_databases[0].database_name, "chikunai-ci-db");
    assert.equal(target.d1_databases[0].database_id, "bfe00d2e-f9c6-4815-bc97-bf40cf68397b");
    assert.equal(target.r2_buckets[0].bucket_name, "chikunai-ci-data");
  }
  // Keep Astro's module layout. Neither application uses the adapter's optional session KV.
  const { main, no_bundle, rules, assets, compatibility_flags } = built;
  const candidate = { ...target, main, no_bundle, rules, assets, compatibility_flags };
  assert.doesNotMatch(
    JSON.stringify(candidate),
    /chikunai-local|LOCAL_PREVIEW|LOCAL_SNAPSHOTS|kv_namespaces|remote"|vars"/,
  );
  const config = dir + "candidate.json";
  writeFileSync(config, JSON.stringify(candidate, null, 2) + "\n");
  // Test the candidate runtime against local storage without any production bindings.
  const local = {
    ...candidate,
    name: built.name,
    routes: [],
    d1_databases: built.d1_databases,
    r2_buckets: built.r2_buckets,
    ratelimits: built.ratelimits,
  };
  writeFileSync(dir + "candidate-local.json", JSON.stringify(local, null, 2) + "\n");
  execFileSync("node_modules/.bin/wrangler", ["deploy", "--dry-run", "--config", config], {
    stdio: "inherit",
  });
}
