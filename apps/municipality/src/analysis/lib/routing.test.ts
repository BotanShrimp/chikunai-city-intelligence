import { sites } from "@chikunai/domain";
import { municipalityContext } from "./municipality";
const city = municipalityContext(sites.find((site) => site.geographyId === "jp-141003")!);
import { describe, expect, it } from "vitest";
import { buildPath } from "./routing";

describe("routing utilities", () => {
  it("builds path omitting empty params", () => {
    expect(buildPath(city, "population", { ward: "141097", empty: "", missing: null })).toBe(
      "/population/?ward=141097",
    );
    expect(buildPath(city, "overview")).toBe("/");
  });
});

it("uses profile slugs only for region pages and preserves the selected metric", () => {
  expect(buildPath(city, "regions", { ward: "141178", metric: "households" })).toBe(
    "/regions/aoba/?metric=households",
  );
  expect(buildPath(city, "regions", { ward: "141186" })).toBe("/regions/tsuzuki/");
  expect(buildPath(city, "regions", { ward: "141097" })).toBe("/regions/kohoku/");
  expect(buildPath(city, "regions", { ward: "141038" })).toBe("/regions/nishi/");
  expect(buildPath(city, "overview", { ward: "141178" })).toBe("/?ward=141178");
});

it("uses the selected municipality's profile instead of Yokohama slugs", () => {
  const other = { ...city, code: "990019", slug: "coast", wards: [] };
  expect(buildPath(other, "regions", { ward: other.code })).toBe("/");
  expect(buildPath(other, "regions", { ward: "141178" })).toBe("/regions/?ward=141178");
  const withWard = { ...other, wards: [{ code: "990001", name: "test", slug: "plain" }] };
  expect(buildPath(withWard, "regions", { ward: "990001" })).toBe("/regions/plain/");
});
