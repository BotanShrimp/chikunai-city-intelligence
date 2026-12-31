import {
  isActive,
  municipalityPrefix,
  type Municipality,
  type prefectures,
} from "@chikunai/domain";
import regions from "../../../../schemas/geographies.json" with { type: "json" };
import { report } from "./protection.ts";
import { readManifest } from "./snapshot-store.ts";

type Prefecture = (typeof prefectures)[number];

type Row = { geography: string; snapshot_id: string; active: string; manifest_digest: string };
async function publication(env: Env, site: Municipality, row?: Row) {
  if (!row) return [];
  return (await readManifest(env.DATA_BUCKET, site, row)).features;
}

export async function directory(pref: Prefecture, request: Request, env: Env) {
  const today = new Date().toISOString().slice(0, 10);
  const members = regions.filter((r) => r.parent_id === pref.region.id && isActive(r, today));
  const list = pref.directory ?? members.map((r) => ({ code: r.code, name: r.name_ja, kana: "" }));
  const sites = new Map(pref.sites.map((s) => [s.city.code, s]));
  const published = await publicationStatus(pref, request, env);
  return list.map((row) => {
    const registered = members.find((r) => r.code === row.code);
    const site = sites.get(row.code);
    const features = published.get(row.code);
    const status = !registered
      ? "未対応"
      : site && !features
        ? "確認できません"
        : features?.length
          ? "公開済み"
          : "登録済み";
    return {
      ...row,
      name: registered?.name_ja ?? row.name,
      registered: !!registered,
      status,
      href: site && features?.length ? municipalityPrefix(site) + "/" : null,
      features: features ?? [],
    };
  });
}

export async function publicationStatus(pref: Prefecture, request: Request, env: Env) {
  const published = new Map<string, string[]>();
  try {
    if (
      env.READ_LIMIT &&
      !(
        await env.READ_LIMIT.limit({
          key:
            "directory:" +
            pref.region.id +
            ":" +
            (request.headers.get("CF-Connecting-IP") || "unknown"),
        })
      ).success
    )
      throw Error("Rate limited");
    // A single read of the published pointers; the digest-verified manifest has the same structure for all municipalities.
    const { results } = await env.DB.prepare(
      `SELECT s.geography,s.snapshot_id,c.snapshot_id AS active,s.manifest_digest
      FROM current_snapshots c JOIN snapshots s USING(geography,snapshot_id)
      WHERE s.geography IN (SELECT value FROM json_each(?))
      AND EXISTS (SELECT 1 FROM snapshot_history h WHERE h.geography=s.geography AND h.snapshot_id=s.snapshot_id)`,
    )
      .bind(JSON.stringify(pref.sites.map((site) => site.geographyId)))
      .all<Row>();
    const byGeography = new Map(results.map((row) => [row.geography, row]));
    const pending = pref.sites.values();
    async function worker() {
      for (const site of pending) {
        try {
          published.set(
            site.city.code,
            await publication(env, site, byGeography.get(site.geographyId)),
          );
        } catch (error) {
          report("directory_snapshot_error", site.geographyId, "/", error);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, pref.sites.length) }, worker));
  } catch (error) {
    report("directory_unavailable", pref.region.id, "/", error);
  }
  return published;
}
