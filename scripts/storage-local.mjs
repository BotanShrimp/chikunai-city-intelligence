import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getPlatformProxy } from "wrangler";
import { sites } from "@chikunai/domain";
import { municipalStore } from "./municipal-store.mjs";

const [
  mode = process.env.npm_lifecycle_event === "release:local" ? "apply" : "check",
  requested,
  domain = "all",
] = process.argv.slice(2);
assert(["apply", "check", "restore"].includes(mode));
assert(["population", "finance", "all"].includes(domain));
if (mode !== "apply") assert.equal(domain, "all");
if (mode === "restore") assert(requested);
assert(process.argv.length <= 5);
const site = sites.find((s) => s.geographyId === "jp-141003");
const root = "data/marts/production/";
const verified = new Map();
async function loadVerified(geo, part, id) {
  assert.equal(geo, site.geographyId);
  const dir = root + "releases/" + id + "/";
  if (!verified.has(id)) {
    const expected = execFileSync(
      "uv",
      ["run", "--offline", "--locked", "python", "-m", "pipelines.jobs.local_snapshot", id],
      { encoding: "utf8" },
    ).trim();
    const bytes = await readFile(dir + "manifest.json");
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected);
    verified.set(id, JSON.parse(bytes));
  }
  return Promise.all(
    verified
      .get(id)
      .datasets.filter((d) => d.domain === part)
      .map(async (entry) => ({ entry, bytes: await readFile(dir + entry.path) })),
  );
}

if (mode === "check" && !requested && process.env.npm_lifecycle_event === "release:local") {
  const id = JSON.parse(await readFile(root + "current.json")).release_id;
  assert.match(id, /^\d{8}T\d{6}Z-[a-f0-9]{8}$/);
  await loadVerified(site.geographyId, "population", id);
  console.log("Validated", id);
  process.exit(0);
}
const proxy = await getPlatformProxy({
  configPath: "apps/municipality/wrangler.jsonc",
  remoteBindings: false,
  envFiles: [],
  persist: { path: "apps/municipality/.wrangler/municipal-v2/v3" },
});
try {
  const store = municipalStore(proxy.env, site, loadVerified, (id) => verified.get(id));
  const before = await store.current();
  const id =
    requested ??
    (mode === "apply"
      ? JSON.parse(await readFile(root + "current.json")).release_id
      : before?.snapshot_id);
  assert(id, "No local snapshot");
  if (mode === "apply" && before?.snapshot_id !== id) {
    const parts = domain === "all" ? ["population", "finance"] : [domain];
    if (before)
      assert(
        id.slice(0, 16) > before.snapshot_id.slice(0, 16),
        "Use restore for a previous snapshot",
      );
    await store.publish(before, id, Object.fromEntries(parts.map((d) => [d, id])));
  } else if (mode === "restore") await store.restore(before, id);
  await store.verify(id);
  const current = await store.current();
  if (mode !== "check") assert.equal(current.snapshot_id, id);
  console.log("Local only", site.geographyId, "verified", id, "current", current);
} finally {
  await proxy.dispose();
}
