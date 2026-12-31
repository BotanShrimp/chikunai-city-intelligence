import geography from "../schemas/geographies.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import rows from "../data/fixtures/geographies.json" with { type: "json" };
import {
  availableFeatures,
  prefectureFor,
  regionFor,
  registry,
  resolveMunicipality,
  sites,
} from "@chikunai/domain";

const [site] = sites;

test("prefecture hosts are exact, legacy standalone host is retired, loopback is explicit", () => {
  assert.equal(resolveMunicipality(new URL("https://yokohama.chikunai.jp/")), undefined);
  assert.equal(resolveMunicipality(new URL("https://kanagawa.chikunai.jp/yokohama/"))?.site, site);
  assert.equal(resolveMunicipality(new URL("https://kanagawa.chikunai.jp/")), undefined);
  for (const host of [
    "www.chikunai.jp",
    site.hostname + ".invalid",
    "127.0.0.1",
    "localhost",
    "unknown.chikunai.jp",
  ]) {
    assert.equal(prefectureFor(host), undefined);
  }
  assert.equal(resolveMunicipality(new URL("http://localhost:4392/yokohama/"), true)?.site, site);
  assert.equal(
    resolveMunicipality(new URL("http://kanagawa.localhost:4392/yokohama/"), true)?.site,
    site,
  );
  assert.equal(resolveMunicipality(new URL("http://yokohama.localhost:4392/"), true), undefined);
});

test("only current members can be selected", () => {
  assert.equal(site.regions.length, 19);
  assert.equal(site.city.parent_id, "jp-140007");
  assert.equal(prefectureFor("kanagawa.chikunai.jp")?.region.id, "jp-140007");
  assert.equal(regionFor(site, new URLSearchParams("ward=141097")).name_ja, "港北区");
  for (const param of ["ward=140007", "ward=invalid", "ward=141097&ward=141003", "ward="])
    assert.equal(regionFor(site, new URLSearchParams(param)), undefined);
});

test("reject invalid metadata before build", () => {
  for (const change of [
    { extensions: ["unknown"] },
    { features: ["other"] },
    { geographyId: "jp-141097" },
    { hostname: "www.chikunai.jp" },
  ])
    assert.throws(() => registry([{ ...site, ...change }], geography));
  assert.throws(() => registry([site, site], geography));
  assert.throws(() =>
    registry(
      [site],
      geography.map((r) => (r.level === "prefecture" ? r : { ...r, valid_to: "2020-01-01" })),
    ),
  );
});

function config(region) {
  return {
    geographyId: region.id,
    hostname: region.slug + ".chikunai.jp",
    features: ["population"],
    series: { monthly: region.slug + "_monthly" },
    extensions: [],
  };
}

test("site registration is separate from geographic membership", () => {
  const configs = rows.slice(0, 4).map(config);
  const group = registry(configs, rows, "2030-01-01");
  for (const s of group.slice(0, 3)) {
    assert.equal(s.regions.length, 1);
    assert.equal(regionFor(s, new URLSearchParams({ ward: rows[4].code })), undefined);
    assert.throws(() => registry([{ ...s, features: ["population", "regionComparison"] }], rows));
  }
  assert.deepEqual(group[3].regions, [rows[3], rows[4], rows[6]]);
  assert.throws(() => registry([config(rows[4])], rows));
  assert.throws(() =>
    registry([configs[0], { ...configs[1], hostname: configs[0].hostname }], rows),
  );
});

test("configured features require matching verified series", () => {
  assert.deepEqual(availableFeatures(site, new Set()), []);
  assert.deepEqual(availableFeatures(site, new Set([site.series.annual])), ["population"]);
  assert.deepEqual(availableFeatures(site, new Set([site.series.monthly])), [
    "population",
    "regionComparison",
  ]);
  assert.deepEqual(availableFeatures(site, new Set([site.series.general])), ["finance"]);
  assert.deepEqual(availableFeatures(site, new Set(Object.values(site.series))), site.features);
  for (const change of [
    { series: {} },
    { series: { ...site.series, monthly: site.series.age } },
    { features: ["population", "population"] },
    { series: { ...site.series, extra: "unknown" } },
  ])
    assert.throws(() => registry([{ ...site, ...change }], geography));
});
