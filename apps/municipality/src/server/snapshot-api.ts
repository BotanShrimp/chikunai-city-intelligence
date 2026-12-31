import { download, type State, type Storage } from "./snapshot-store.ts";
import { missing, json } from "./snapshot-responses.ts";
export async function snapshotApi(
  request: Request,
  env: Storage,
  state: State,
  path: string,
  file: RegExpMatchArray | null,
  api: RegExpMatchArray | null,
  domain: string | undefined,
) {
  const geo = state.release.geography;
  const { entries, release, manifest, features } = state;
  const snapshot = release.release_id;
  if (file) {
    const entry = entries.find((e) => e.path === file[2]);
    if (!entry) return missing();
    const { bytes } = await download(env, geo, snapshot, entry);
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: '"' + entry.sha256 + '"',
    };
    if (request.headers.get("If-None-Match") === headers.ETag)
      return new Response(null, { status: 304, headers });
    return new Response(request.method === "HEAD" ? null : bytes, { headers });
  }
  if (api) return json({ release, manifest });
  if (path === "/api/v1/health")
    return json(
      { status: "ok", geography: geo, release_id: snapshot, checks: { d1: "ok", r2: "ok" } },
      { "X-Chikunai-Storage": "municipal" },
    );
  if (path === "/api/v1/catalog" || path === "/api/v1/indicators") {
    if (domain && !features.includes(domain)) return missing();
    const datasets = entries.filter((e) => !domain || e.domain === domain);
    if (path.endsWith("catalog")) return json({ count: datasets.length, datasets });
    // Only definitions whose complete source ID set belongs to this manifest are exposed.
    const { results } = await env.DB.prepare(
      "SELECT * FROM indicators ORDER BY domain, indicator_id",
    )
      .bind()
      .all<{ source_dataset_ids: string; domain: string }>();
    const indicators = results
      .map((row) => ({
        ...row,
        source_dataset_ids: JSON.parse(row.source_dataset_ids) as string[],
      }))
      .filter(
        (row) =>
          row.source_dataset_ids.length &&
          row.source_dataset_ids.every((id) =>
            datasets.some(
              (d) =>
                d.domain === row.domain && (d.source_dataset_ids ?? [d.dataset_id]).includes(id),
            ),
          ),
      );
    return json({ count: indicators.length, indicators });
  }
  return missing();
}
