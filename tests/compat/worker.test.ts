import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { sites } from "@chikunai/domain";
import { secureResponse } from "@chikunai/ui/security";
import { snapshotRequest } from "../../apps/municipality/src/server/snapshots";
import {
  MOCK_WARD_MONTHLY,
  MOCK_CITY_ANNUAL,
  MOCK_AGE_WARD,
  MOCK_FIN_ORDINARY,
  MOCK_FIN_GENERAL,
  MOCK_FIN_DEBT,
} from "../../data/fixtures/browser";

const site = sites[0],
  prefix = "/yokohama",
  origin = "https://kanagawa.chikunai.jp",
  geo = site.geographyId;
const id = "20261228T031129Z-a50bcf51",
  older = "20261228T030225Z-3e494471";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const data = {
  "population/population_ward_monthly.json": MOCK_WARD_MONTHLY,
  "population/population_city_annual.json": MOCK_CITY_ANNUAL,
  "population/population_age_ward.json": MOCK_AGE_WARD,
  "finance/finance_ordinary_account.json": MOCK_FIN_ORDINARY,
  "finance/finance_general_account.json": MOCK_FIN_GENERAL,
  "finance/finance_municipal_debt.json": MOCK_FIN_DEBT,
};
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("../../migrations/0005_municipal_snapshots.sql", "utf8"));
  db.exec("CREATE TABLE indicators(indicator_id TEXT, domain TEXT, source_dataset_ids TEXT)");
  db.prepare("INSERT INTO indicators VALUES (?,?,?)").run(
    "owned",
    "population",
    JSON.stringify([MOCK_WARD_MONTHLY.dataset_id]),
  );
  db.prepare("INSERT INTO indicators VALUES (?,?,?)").run(
    "other",
    "population",
    JSON.stringify(["other_municipality"]),
  );
  const objects = new Map<string, string>();
  const entries = Object.entries(data).map(([path, payload]) => {
    const domain = path.split("/")[0];
    const release_id = domain === "finance" ? older : id;
    const raw = JSON.stringify({ ...payload, release_id, municipality_code: site.city.code });
    const object_key = `releases/${geo.slice(0, 5)}/${geo}/${domain}/${release_id}/${path.split("/")[1]}`;
    objects.set(object_key, raw);
    return {
      path,
      domain,
      release_id,
      dataset_id: payload.dataset_id,
      status: "published",
      sha256: hash(raw),
      size_bytes: Buffer.byteLength(raw),
      source_url: payload.source_url,
      license_id: payload.license_id,
      period: payload.period,
    };
  });
  const manifest = {
    schema_version: "2.0",
    geography: geo,
    municipality_code: site.city.code,
    release_id: id,
    generated_at: "2026-12-28T03:11:29Z",
    is_fixture: false,
    datasets: entries,
    history: [],
  };
  const key = `snapshots/${geo.slice(0, 5)}/${geo}/${id}/publication.json`;
  const manifestRaw = JSON.stringify(manifest);
  objects.set(key, manifestRaw);
  db.prepare("INSERT INTO snapshots VALUES(?,?,?)").run(geo, id, hash(manifestRaw));
  db.prepare("INSERT INTO snapshot_history(geography,revision,snapshot_id) VALUES(?,1,?)").run(
    geo,
    id,
  );
  for (const domain of ["population", "finance"]) {
    const version = domain === "finance" ? older : id;
    db.prepare("INSERT INTO domain_releases VALUES(?,?,?,?)").run(
      geo,
      domain,
      version,
      hash("domain"),
    );
    db.prepare("INSERT INTO snapshot_releases VALUES(?,?,?,?)").run(geo, id, domain, version);
    for (const e of entries.filter((e) => e.domain === domain)) {
      db.prepare("INSERT INTO domain_files VALUES(?,?,?,?,?,?)").run(
        geo,
        domain,
        version,
        e.path,
        `releases/${geo.slice(0, 5)}/${geo}/${domain}/${version}/${e.path.split("/")[1]}`,
        e.sha256,
      );
    }
  }
  const prepare = vi.fn((sql: string) => ({
    bind: (...args: string[]) => ({
      first: async () => db.prepare(sql).get(...args),
      all: async () => ({ results: db.prepare(sql).all(...args) }),
    }),
  }));
  const get = vi.fn(async (key: string) =>
    objects.has(key) ? new Response(objects.get(key)) : null,
  );
  const limit = vi.fn(async () => ({ success: true }));
  const env = { DB: { prepare }, DATA_BUCKET: { get }, READ_LIMIT: { limit } } as unknown as Env;
  const request = (path: string, init?: RequestInit) =>
    snapshotRequest(new Request(origin + prefix + path, init), env, {
      site,
      prefix,
      path: path.split("?")[0],
    });
  return { db, manifest, objects, key, prepare, get, limit, request, env };
}

it("serves flat release metadata, pins catalog and dictionary, and preserves inherited bytes", async () => {
  const { db, manifest, objects, request } = setup();
  try {
    const current = (await request("/api/v1/releases/current")) as Response;
    expect(await current.json()).toMatchObject({ manifest });
    const catalog = (await request("/api/v1/catalog?domain=finance&release_id=" + id)) as Response;
    expect((await catalog.json()).datasets).toHaveLength(3);
    const indicators = (await request("/api/v1/indicators?release_id=" + id)) as Response;
    expect(
      (await indicators.json()).indicators.map((i: { indicator_id: string }) => i.indicator_id),
    ).toEqual(["owned"]);
    const entry = manifest.datasets.find((e) => e.domain === "finance")!;
    const path = "/data/v1/" + id + "/" + entry.path;
    const file = (await request(path)) as Response;
    const raw = objects.get(
      `releases/${geo.slice(0, 5)}/${geo}/finance/${older}/${entry.path.split("/")[1]}`,
    );
    expect(await file.text()).toBe(raw);
    expect(file.headers.get("etag")).toBe('"' + entry.sha256 + '"');
    expect(((await request(path, { method: "HEAD" })) as Response).body).toBeNull();
    expect(
      (
        (await request(path, {
          headers: { "If-None-Match": file.headers.get("etag")! },
        })) as Response
      ).status,
    ).toBe(304);
  } finally {
    db.close();
  }
});
it("rejects incompatible manifests, missing bytes and bad index metadata", async () => {
  const { db, objects, key, request, manifest } = setup();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const wrong = JSON.stringify({ ...manifest, schema_version: "1.0", publication: manifest });
    objects.set(key, wrong);
    db.prepare("UPDATE snapshots SET manifest_digest=?").run(hash(wrong));
    expect(((await request("/api/v1/health")) as Response).status).toBe(503);
    const raw = JSON.stringify(manifest);
    objects.set(key, raw);
    db.prepare("UPDATE snapshots SET manifest_digest=?").run(hash(raw));
    const entry = manifest.datasets[0];
    objects.delete(
      `releases/${geo.slice(0, 5)}/${geo}/population/${id}/${entry.path.split("/")[1]}`,
    );
    expect(((await request("/data/v1/" + id + "/" + entry.path)) as Response).status).toBe(503);
    db.prepare("UPDATE domain_files SET digest=?").run("0".repeat(64));
    expect(((await request("/data/v1/" + id + "/" + entry.path)) as Response).status).toBe(503);
  } finally {
    log.mockRestore();
    db.close();
  }
});
it("rejects bad parameters, writes and excessive reads before touching storage", async () => {
  const { db, request, prepare, get, limit } = setup();
  try {
    expect(((await request("/api/v1/catalog?domain=bad")) as Response).status).toBe(400);
    expect(((await request("/api/v1/catalog?release_id=bad")) as Response).status).toBe(400);
    expect(((await request("/api/v1/unknown")) as Response).status).toBe(404);
    expect(((await request("/api/v1/health", { method: "POST" })) as Response).status).toBe(405);
    limit.mockResolvedValue({ success: false });
    const denied = (await request("/api/v1/health")) as Response;
    expect(denied.status).toBe(429);
    expect(denied.headers.get("Retry-After")).toBe("60");
    expect(await denied.json()).toEqual({ error: "rate_limited" });
    expect(prepare).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  } finally {
    db.close();
  }
});
it("builds canonical documents, published detail pages and summaries from actual entries", async () => {
  const { db, request } = setup();
  try {
    const page = await request("/regions/kohoku/");
    if (page instanceof Response) throw Error("Missing profile");
    expect(page.head).toContain(origin + prefix + "/regions/kohoku/");
    expect(page.rows.some((row) => row.note?.includes("国勢調査基準"))).toBe(true);
    expect(page.entries.every((e) => e.domain === "population")).toBe(true);
    const detail = await request("/data/ordinary-account/");
    if (detail instanceof Response) throw Error("Missing detail");
    expect(detail.entries).toHaveLength(1);
    expect(detail.entries[0].release_id).toBe(older);
    const markdown = (await request("/finance/index.md")) as Response;
    expect(await markdown.text()).toContain("データ版: " + older);
    const guide = (await request("/llms.txt")) as Response;
    expect(await guide.text()).toContain(origin + prefix + "/api/v1/releases/current");
    expect(((await request("/skills/yokohama-ci-data/SKILL.md")) as Response).status).toBe(404);
    const sitemap = (await request("/sitemap.xml")) as Response;
    expect((await sitemap.text()).match(/<loc>/g)).toHaveLength(32);
  } finally {
    db.close();
  }
});
it("preserves JSON cache validators and never reuses CSP nonces", () => {
  const req = new Request(origin + prefix + "/");
  const html = () =>
    secureResponse(
      req,
      new Response("<html></html>", { headers: { "Content-Type": "text/html", ETag: "old" } }),
    );
  const first = html(),
    second = html();
  expect(first.headers.get("content-security-policy")).not.toBe(
    second.headers.get("content-security-policy"),
  );
  expect(first.headers.get("etag")).toBeNull();
  expect(first.headers.get("cache-control")).toContain("no-store");
  const json = secureResponse(
    req,
    new Response("{}", {
      headers: {
        "Content-Type": "application/json",
        ETag: "tag",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    }),
  );
  expect(json.headers.get("etag")).toBe("tag");
  expect(json.headers.get("cache-control")).toContain("immutable");
});
