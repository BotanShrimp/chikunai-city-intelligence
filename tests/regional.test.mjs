import directory from "../municipalities/kanagawa/portal/directory.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collect } from "../scripts/municipalities.mjs";
import rows from "../schemas/geographies.json" with { type: "json" };
import additional from "../data/fixtures/phase2/saitama.json" with { type: "json" };
import registered from "../municipalities/registered.json" with { type: "json" };

import prefectures from "../municipalities/prefectures.json" with { type: "json" };

test("only explicitly registered sites are included in the generated directory", () => {
  assert.deepEqual(collect("municipalities", rows), { municipalities: registered, prefectures });
});

test("Saitama registration cannot claim Yokohama or change its configuration", (t) => {
  const root = mkdtempSync(join(tmpdir(), "regional-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync("municipalities/kanagawa", join(root, "kanagawa"), { recursive: true });
  const pref = join(root, "saitama");
  const city = join(pref, "saitama");
  mkdirSync(city, { recursive: true });
  const data = [...rows, ...additional];
  const config = {
    geographyId: "jp-111007",
    hostname: "sample.chikunai.jp",
    features: [],
    extensions: [],
    series: {},
  };
  writeFileSync(join(city, "municipality.json"), JSON.stringify(config));
  const set = (ids) =>
    writeFileSync(
      join(pref, "prefecture.json"),
      JSON.stringify({
        geographyId: "jp-110001",
        hostname: "saitama.chikunai.jp",
        municipalities: ids,
      }),
    );
  const kanagawa = registered.filter((r) => r.geographyId === "jp-141003");
  set([]);
  assert.deepEqual(collect(root, data).municipalities, kanagawa);
  set(["jp-111007"]);
  const generated = collect(root, data);
  assert.deepEqual(generated.municipalities, [...kanagawa, config]);
  assert.equal(generated.prefectures[1].hostname, "saitama.chikunai.jp");
  assert.equal(generated.prefectures[1].portal, undefined);
  assert.equal(generated.prefectures[1].directory, undefined);
  set(["jp-141003"]);
  assert.throws(() => collect(root, data), /membership/);
  set(["jp-111007", "jp-111007"]);
  assert.throws(() => collect(root, data), /municipality/);
});

test("Kanagawa reference directory covers municipalities once and excludes wards", () => {
  assert.equal(new Set(directory.map((r) => r.code)).size, 33);
  assert.deepEqual(
    ["市", "町", "村"].map((t) => directory.filter((r) => r.name.endsWith(t)).length),
    [19, 13, 1],
  );
  for (const row of directory) {
    assert.match(row.code, /^14[0-9]{4}$/);
    assert.match(row.kana, /^[ぁ-ん]+$/);
  }
  for (const r of rows.filter((r) => r.parent_id === "jp-140007")) {
    assert.equal(directory.find((d) => d.code === r.code)?.name, r.name_ja);
  }
});
