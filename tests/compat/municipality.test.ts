import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { registry } from "@chikunai/domain";
import regions from "../../data/fixtures/geographies.json";
import fixture from "../../data/fixtures/storage.json";
import { publicationStatus } from "../../apps/municipality/src/server/directory";
import { snapshotRequest } from "../../apps/municipality/src/server/snapshots";
import {
  municipalityContext,
  seriesPath,
} from "../../apps/municipality/src/analysis/lib/municipality";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const sites = registry(
  regions.slice(0, 2).map((r) => ({
    hostname: r.slug + ".chikunai.jp",
    geographyId: r.id,
    series: { monthly: "monthly" },
    features: ["population"],
    extensions: [],
  })),
  regions,
);
const id = fixture.versions[0];
const file = fixture.population.path;
const origin = "https://example.chikunai.jp";
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(new URL("../../migrations/0005_municipal_snapshots.sql", import.meta.url), "utf8"),
  );
  const objects = new Map<string, string>();
  for (const site of sites) {
    const geo = site.geographyId;
    const code = site.city.code;
    const sample = fixture.population.sample;
    const bytes = JSON.stringify({
      release_id: id,
      municipality_code: code,
      dataset_id: "monthly",
      dates: sample.dates,
      series_by_geography: [{ geography_code: code, ...sample }],
    });
    const key = `releases/${geo.slice(0, 5)}/${geo}/population/${id}/monthly.json`;
    objects.set(key, bytes);
    const manifest = JSON.stringify({
      schema_version: "2.0",
      municipality_code: code,
      is_fixture: false,
      generated_at: "2026-12-28T00:00:00Z",
      history: [],
      geography: geo,
      release_id: id,
      datasets: [
        {
          path: file,
          release_id: id,
          domain: "population",
          dataset_id: "monthly",
          sha256: hash(bytes),
          size_bytes: Buffer.byteLength(bytes),
          status: "published",
        },
      ],
    });
    objects.set(`snapshots/${geo.slice(0, 5)}/${geo}/${id}/publication.json`, manifest);
    db.prepare("INSERT INTO snapshots VALUES(?,?,?)").run(geo, id, hash(manifest));
    db.prepare("INSERT INTO snapshot_history(geography,revision,snapshot_id) VALUES(?,1,?)").run(
      geo,
      id,
    );
    db.prepare("INSERT INTO domain_releases VALUES(?,'population',?,?)").run(
      geo,
      id,
      hash(manifest),
    );
    db.prepare("INSERT INTO domain_files VALUES(?,'population',?,?,?,?)").run(
      geo,
      id,
      file,
      key,
      hash(bytes),
    );
    db.prepare("INSERT INTO snapshot_releases VALUES(?,?,'population',?)").run(geo, id, id);
  }
  const prepare = vi.fn((sql: string) => ({
    bind: (...args: string[]) => ({
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      first: async () => db.prepare(sql).get(...args),
    }),
  }));
  const get = vi.fn(async (key: string) =>
    objects.has(key) ? new Response(objects.get(key)) : null,
  );
  const limit = vi.fn(async () => ({ success: true }));
  const env = { DB: { prepare }, DATA_BUCKET: { get }, READ_LIMIT: { limit } } as unknown as Env;
  return { db, env, prepare, get, limit, objects };
}
it("reads the directory once and isolates a missing municipal manifest", async () => {
  const { env, db, objects, prepare, get } = setup();
  const pref = { sites, region: { id: sites[0].city.parent_id } } as Parameters<
    typeof publicationStatus
  >[0];
  const geo = sites[0].geographyId;
  objects.delete(`snapshots/${geo.slice(0, 5)}/${geo}/${id}/publication.json`);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const result = await publicationStatus(pref, new Request(origin), env);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare.mock.calls[0][0]).not.toContain("snapshot_files");
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.has(sites[0].city.code)).toBe(false);
    expect(result.get(sites[1].city.code)).toEqual(["population"]);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
      event: "directory_snapshot_error",
      geography: sites[0].geographyId,
    });
  } finally {
    log.mockRestore();
    db.close();
  }
});
it("isolates cached data and renders only published municipal series", async () => {
  const { env, db, prepare, limit } = setup();
  const saved = new Map<string, Response>();
  const edge = {
    cache: {
      match: vi.fn(async (r: Request) => saved.get(r.url)?.clone()),
      put: vi.fn(async (key: string, value: Response) => {
        saved.set(key, value);
      }),
    },
    waitUntil: vi.fn(),
  };
  try {
    for (const site of sites) {
      const prefix = "/" + site.city.slug;
      const read = (path: string, headers?: HeadersInit) =>
        snapshotRequest(
          new Request(origin + prefix + path + "?utm_source=ignored", { headers }),
          env,
          { site, prefix, path },
          edge,
        );
      const path = "/data/v1/" + id + "/" + file;
      const first = (await read(path)) as Response;
      expect(first.status).toBe(200);
      const original = await env.DATA_BUCKET.get(
        `releases/${site.geographyId.slice(0, 5)}/${site.geographyId}/population/${id}/monthly.json`,
      );
      expect(await first.text()).toBe(await original!.text());
      const guide = (await read("/llms.txt")) as Response;
      expect(guide.status).toBe(200);
      const guideText = await guide.text();
      expect(guideText).toContain(site.city.name_ja);
      expect(guideText).toContain(path);
      expect(guideText).not.toMatch(/横浜|141003|yokohama|finance\//i);
      const markdown = await read("/population/index.md");
      expect(markdown).toBeInstanceOf(Response);
      expect((markdown as Response).headers.get("content-type")).toContain("text/markdown");
      expect(await (markdown as Response).text()).toContain(site.city.name_ja + "の人口");
      const queries = prepare.mock.calls.length;
      expect((await ((await read(path)) as Response).json()).municipality_code).toBe(
        site.city.code,
      );
      expect(
        ((await read(path, { "If-None-Match": first.headers.get("etag")! })) as Response).status,
      ).toBe(304);
      expect(prepare).toHaveBeenCalledTimes(queries);
      const model = await read("/population/");
      if (model instanceof Response) throw Error("Missing population page");
      expect(model.rows).toContainEqual(
        expect.objectContaining({
          label: site.city.name_ja + "の人口",
          period: fixture.population.sample.dates[0],
          value: fixture.population.sample.population[0] + "人",
        }),
      );
      expect(model.topics.map((t) => t.path)).toEqual(["/population/"]);
      expect(JSON.stringify(model)).not.toMatch(/横浜|141003|yokohama/i);
      const city = municipalityContext(site);
      expect(seriesPath(city, model.entries, id, "monthly")).toBe(path);
      for (const role of ["age", "annual", "general", "debt", "ordinary"])
        expect(seriesPath(city, model.entries, id, role)).toBeNull();
      for (const missing of [
        "/regions/compare/",
        "/finance/",
        "/data/v1/" + id + "/finance/general.json",
      ])
        expect(((await read(missing)) as Response).status).toBe(404);
      expect(((await read("/api/v1/health")) as Response).status).toBe(200);
      expect(limit).toHaveBeenCalledWith({ key: site.geographyId + ":unknown" });
    }
    expect(edge.cache.put).toHaveBeenCalledTimes(2);
    expect(saved.size).toBe(2);
    for (const key of saved.keys()) expect(key).not.toContain("?");
  } finally {
    db.close();
  }
});

it("rejects unknown API and invalid catalog query before accessing storage", async () => {
  const { env, db, prepare, get } = setup();
  const site = sites[0];
  const prefix = "/" + site.city.slug;
  try {
    for (const [path, search, status] of [
      ["/api/v1/unknown", "", 404],
      ["/api/v1/catalog", "?domain=unknown", 400],
      ["/api/v1/indicators", "?domain=population&domain=finance", 400],
    ] as const) {
      const res = await snapshotRequest(new Request(origin + prefix + path + search), env, {
        site,
        prefix,
        path,
      });
      expect(res).toBeInstanceOf(Response);
      expect((res as Response).status).toBe(status);
    }
    expect(prepare).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  } finally {
    db.close();
  }
});

it("rejects incorrect manifest sizes without serving bytes", async () => {
  const { env, db, objects } = setup();
  const site = sites[0];
  const geo = site.geographyId;
  const key = `snapshots/${geo.slice(0, 5)}/${geo}/${id}/publication.json`;
  const manifest = JSON.parse(objects.get(key)!);
  manifest.datasets[0].size_bytes++;
  const raw = JSON.stringify(manifest);
  objects.set(key, raw);
  db.prepare("UPDATE snapshots SET manifest_digest=? WHERE geography=? AND snapshot_id=?").run(
    hash(raw),
    site.geographyId,
    id,
  );
  const prefix = "/" + site.city.slug;
  const path = "/data/v1/" + id + "/" + file;
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await snapshotRequest(new Request(origin + prefix + path), env, {
      site,
      prefix,
      path,
    });
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(503);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ error: "File index mismatch" });
  } finally {
    log.mockRestore();
    db.close();
  }
});
