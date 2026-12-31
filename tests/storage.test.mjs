import { snapshotRequest } from "../apps/municipality/src/server/snapshots.ts";
import { registry, serviceDirectory } from "@chikunai/domain";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getPlatformProxy } from "wrangler";
import { municipalStore, resolveFile } from "../scripts/municipal-store.mjs";
import regions from "../data/fixtures/geographies.json" with { type: "json" };
import fixture from "../data/fixtures/storage.json" with { type: "json" };

const [first, next, third, last] = fixture.versions;
const path = fixture.population.path;
const a = regions[0].id,
  b = regions[1].id;
function makeStore(env, geo, guard = () => {}, ownerCode = geo.slice(3)) {
  const series = { monthly: "monthly" };
  if (geo === a) series.general = "general";
  return municipalStore(env, { geographyId: geo, series }, async (owner, domain, id) => {
    assert.equal(owner, geo);
    await guard(domain, id);
    const { path, role } = fixture[domain];
    const bytes = Buffer.from(
      JSON.stringify({
        municipality_code: ownerCode,
        release_id: id,
        dataset_id: role,
        ...(domain === "population"
          ? {
              dates: fixture.population.sample.dates,
              series_by_geography: [
                {
                  geography_code: ownerCode,
                  population: fixture.population.sample.population,
                  households: fixture.population.sample.households,
                },
              ],
            }
          : { annual_totals: [{ fiscal_year: 2025, expenditure_actual: 1000 }] }),
      }),
    );
    return [
      {
        entry: {
          path,
          domain,
          dataset_id: role,
          status: "published",
          size_bytes: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        },
        bytes,
      },
    ];
  });
}
async function setup(t) {
  const proxy = await getPlatformProxy({
    configPath: "apps/municipality/wrangler.jsonc",
    persist: false,
    remoteBindings: false,
    envFiles: [],
  });
  t.after(() => proxy.dispose());
  const { DB, DATA_BUCKET } = proxy.env;
  const sql = await readFile("migrations/0005_municipal_snapshots.sql", "utf8");
  await DB.exec(
    sql
      .replace(/^--.*$/gm, "")
      .split(";")
      .filter((s) => s.trim())
      .map((s) => s.replace(/\s+/g, " ").trim() + ";")
      .join("\n"),
  );
  return { DB, DATA_BUCKET };
}

test("shared local D1 and R2 isolate owners, versions and rollback", async (t) => {
  const env = await setup(t);
  const { DB, DATA_BUCKET } = env;
  const left = makeStore(env, a),
    right = makeStore(env, b);
  await assert.rejects(left.publish(null, first, { population: first }), /Incomplete/);
  assert.equal(await left.current(), null);
  assert.equal(await resolveFile(DB, a, first, path), null);
  const mismatched = makeStore(env, b, undefined, a.slice(3));
  await assert.rejects(
    mismatched.publish(null, first, { population: first }),
    /Wrong municipality/,
  );
  assert.equal(await right.current(), null);
  const old = await left.publish(null, first, { population: first, finance: first });
  const other = await right.publish(null, first, { population: first });
  const original = await resolveFile(DB, b, first, path);
  assert.equal(
    original.object_key,
    `releases/${b.slice(0, 5)}/${b}/population/${first}/monthly.json`,
  );
  assert.equal(
    (await (await DATA_BUCKET.get(original.object_key)).json()).municipality_code,
    b.slice(3),
  );
  await assert.rejects(right.publish(other, next, { population: first }), /No changed release/);
  await assert.rejects(right.restore(other, next), /Unknown snapshot/);
  assert.notDeepEqual(original, await resolveFile(DB, a, first, path));
  assert.equal(await resolveFile(DB, b, first, fixture.finance.path), null);
  assert.equal(await resolveFile(DB, b, first, "../" + path), null);
  const active = await left.publish(old, next, { population: next });
  assert.equal(await resolveFile(DB, b, next, path), null);
  await assert.rejects(
    DB.prepare("INSERT INTO snapshot_releases VALUES (?,?,?,?)")
      .bind(b, first, "finance", first)
      .run(),
    /FOREIGN KEY/,
  );
  await assert.rejects(right.restore(other, next), /Unknown snapshot/);
  assert.deepEqual(
    await resolveFile(DB, a, next, fixture.finance.path),
    await resolveFile(DB, a, first, fixture.finance.path),
  );
  const blocked = makeStore(env, a, (domain) => {
    if (domain === "finance") throw Error("Permission withdrawn");
  });
  await assert.rejects(
    blocked.publish(active, third, { population: third }),
    /Permission withdrawn/,
  );
  await assert.rejects(blocked.restore(active, first), /Permission withdrawn/);
  assert.deepEqual(await left.current(), active);
  const restored = await left.restore(active, first);
  assert.equal(restored.snapshot_id, first);
  await assert.rejects(left.publish(old, third, { population: third }), /conflict/);
  await left.verify(next);
  assert.deepEqual(await right.current(), other);
  assert.deepEqual(await resolveFile(DB, b, first, path), original);
  await right.verify(first);
  assert.equal(await DATA_BUCKET.get("current.json"), null);
  const file = await resolveFile(DB, a, next, path);
  await DATA_BUCKET.put(file.object_key, "corrupt");
  await assert.rejects(left.restore(restored, next), /inconsistent/);
  assert.deepEqual(await left.current(), restored);
  await right.verify(first);
});

test("only one concurrent D1 batch commits; orphan uploads stay private", async (t) => {
  const env = await setup(t);
  const store = makeStore(env, b);
  const old = await store.publish(null, first, { population: first });
  let resume;
  const gate = new Promise((r) => {
    resume = r;
  });
  let arrived = 0;
  const racing = makeStore(env, b, async () => {
    if (++arrived === 2) resume();
    await gate;
  });
  const results = await Promise.allSettled(
    [next, third].map((id) => racing.publish(old, id, { population: id })),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const winner = await store.current();
  assert.equal(winner.revision, 2);
  const loser = winner.snapshot_id === next ? third : next;
  assert.equal(await resolveFile(env.DB, b, loser, path), null);
  await store.verify(winner.snapshot_id);
  await assert.rejects(store.publish(winner, loser, { population: last }), /inconsistent object/);
  assert.equal(await resolveFile(env.DB, b, loser, path), null);
  await assert.rejects(store.publish(winner, last, { population: loser, finance: last }));
  assert.deepEqual(await store.current(), winner);
});

test("municipal API, page models, discovery and directory share the same scope", async (t) => {
  const env = await setup(t);
  const sites = registry(
    regions.slice(0, 2).map((r, i) => ({
      geographyId: r.id,
      hostname: r.slug + ".chikunai.jp",
      features: i ? ["population"] : ["population", "finance"],
      series: i ? { monthly: "monthly" } : { monthly: "monthly", general: "general" },
      extensions: [],
    })),
    regions,
  );
  const [city, town] = sites;
  assert.deepEqual(
    serviceDirectory(sites).map((x) => x.topics),
    [["人口", "財政"], ["人口"]],
  );
  const left = makeStore(env, a);
  const old = await left.publish(null, first, { population: first, finance: first });
  await makeStore(env, b).publish(null, first, { population: first });
  await left.publish(old, next, { population: next });
  const get = (site, url, init, bindings = env) =>
    snapshotRequest(new Request("https://" + site.hostname + url, init), bindings, {
      site,
      path: new URL(url, "https://" + site.hostname).pathname,
      prefix: "",
    });
  for (const site of [city, town, city]) {
    const home = await get(site, "/");
    assert.equal(home.snapshot, site === city ? next : first);
    assert.ok(home.head.includes("https://" + site.hostname + "/"));
    assert.ok(home.title.includes(site.city.name_ja));
    assert.ok(
      home.rows.some((row) => row.value === fixture.population.sample.population[0] + "人"),
    );
    assert.equal(home.topics.length, site.features.length);
    assert.equal(
      (await (await get(site, "/sitemap.xml")).text()).includes("/finance/"),
      site === city,
    );
    const current = await (await get(site, "/api/v1/releases/current")).json();
    assert.equal(current.release.geography, site.geographyId);
    const file = "/data/v1/" + first + "/" + path;
    const response = await get(site, file);
    assert.equal((await response.json()).municipality_code, site.city.code);
    assert.equal((await get(site, file, { method: "HEAD" })).body, null);
    assert.equal(
      (await get(site, file, { headers: { "If-None-Match": response.headers.get("ETag") } }))
        .status,
      304,
    );
  }
  for (const url of [
    "/finance/",
    "/finance/index.md",
    "/regions/compare/",
    "/api/v1/catalog?domain=finance",
  ])
    assert.equal((await get(town, url)).status, 404);
  assert.equal((await get(town, "/?ward=" + city.city.code)).status, 400);
  let reads = 0;
  for (const url of ["/api/v1/releases/" + next, "/data/v1/" + next + "/" + path])
    assert.equal(
      (
        await get(
          town,
          url,
          {},
          {
            ...env,
            DATA_BUCKET: {
              get() {
                reads++;
              },
            },
          },
        )
      ).status,
      404,
    );
  assert.equal(reads, 0);
  await env.DATA_BUCKET.put((await resolveFile(env.DB, b, first, path)).object_key, "{}");
  assert.equal((await get(town, "/")).status, 503);
});
