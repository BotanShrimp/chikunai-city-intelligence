import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { format } from "prettier";
import { registry } from "../packages/domain/registry.ts";
import regions from "../schemas/geographies.json" with { type: "json" };

const read = (file) => JSON.parse(readFileSync(file, "utf8"));

// Only explicitly listed IDs are eligible. The directory is derived from the verified ledger.
export function collect(root, rows) {
  registry([], rows);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const hosts = new Set(["www.chikunai.jp"]);
  const configs = [];
  const prefectures = [];
  for (const name of readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()) {
    const directory = join(root, name);
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw Error("Invalid directory: " + name);
    const entry = read(join(directory, "prefecture.json"));
    const pref = byId.get(entry.geographyId);
    if (
      pref?.level !== "prefecture" ||
      pref.slug !== name ||
      entry.hostname !== name + ".chikunai.jp" ||
      hosts.has(entry.hostname) ||
      !Array.isArray(entry.municipalities)
    )
      throw Error("Invalid prefecture: " + name);
    for (const key of ["officialStatistics", "directorySource"]) {
      const link = entry.portal?.[key];
      if (link === undefined) continue;
      if (
        typeof link?.title !== "string" ||
        !link.title.trim() ||
        URL.parse(link.url)?.protocol !== "https:"
      )
        throw Error("Invalid prefecture portal link: " + name + "/" + key);
    }
    hosts.add(entry.hostname);
    const catalogPath = join(directory, "portal", "directory.json");
    prefectures.push({
      geographyId: pref.id,
      hostname: entry.hostname,
      portal: entry.portal,
      directory: existsSync(catalogPath) ? read(catalogPath) : undefined,
    });
    for (const id of entry.municipalities) {
      const city = byId.get(id);
      if (city?.parent_id !== pref.id) throw Error("Invalid prefecture membership: " + id);
      const config = read(join(directory, city.slug, "municipality.json"));
      if (config.geographyId !== id) throw Error("Wrong geography: " + id);
      configs.push(config);
    }
  }
  if (configs.some((c) => hosts.has(c.hostname))) throw Error("Conflicting host");
  registry(configs, rows);
  return { municipalities: configs, prefectures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { municipalities, prefectures } = collect("municipalities", regions);
  for (const [file, data] of [
    ["municipalities/registered.json", municipalities],
    ["municipalities/prefectures.json", prefectures],
  ]) {
    const content = await format(JSON.stringify(data), { parser: "json", printWidth: 100 });
    if (process.argv.includes("--check")) {
      if (content !== readFileSync(file, "utf8")) throw Error("Run npm run registry");
    } else writeFileSync(file, content);
  }
}
