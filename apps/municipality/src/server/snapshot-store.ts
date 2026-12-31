import { roleDetails } from "@chikunai/domain/datasets";
import { verifyDigest } from "./digest.ts";
import { availableFeatures, type Municipality } from "@chikunai/domain";

export type Storage = Pick<Env, "DB" | "DATA_BUCKET" | "READ_LIMIT"> & { LOCAL_PREVIEW?: string };
export type Entry = {
  path: string;
  dataset_id: string;
  source_dataset_ids?: string[];
  release_id: string;
  domain: string;
  sha256: string;
  size_bytes: number;
  source_url?: string;
  license_id?: string;
  period?: string;
  status: string;
};
type Manifest = {
  schema_version: "2.0";
  geography: string;
  municipality_code: string;
  release_id: string;
  generated_at: string;
  is_fixture: false;
  datasets: Entry[];
  history: unknown[];
};
export const snapshotVersion = /^\d{8}T\d{6}Z-[a-f0-9]{8}$/;
async function read(bucket: R2Bucket, key: string, digest: string) {
  const object = await bucket.get(key);
  if (!object) throw Error("Missing object");
  const bytes = await object.arrayBuffer();
  await verifyDigest(bytes, digest);
  return bytes;
}

export async function load(db: D1Database, bucket: R2Bucket, site: Municipality, id?: string) {
  const geo = site.geographyId;
  const row = await db
    .prepare(
      `SELECT s.snapshot_id,s.manifest_digest,c.snapshot_id AS active
    FROM snapshots s JOIN current_snapshots c ON s.geography=c.geography
    WHERE s.geography=? AND s.snapshot_id=coalesce(?,c.snapshot_id) AND EXISTS (SELECT 1 FROM snapshot_history h WHERE h.geography=s.geography AND h.snapshot_id=s.snapshot_id)`,
    )
    .bind(geo, id ?? null)
    .first<{ snapshot_id: string; manifest_digest: string; active: string }>();
  if (!row) return;
  return readManifest(bucket, site, row);
}
export async function readManifest(
  bucket: R2Bucket,
  site: Municipality,
  row: { snapshot_id: string; manifest_digest: string; active: string },
) {
  const geo = site.geographyId;
  const snapshot = row.snapshot_id;
  if (!snapshotVersion.test(snapshot) || !snapshotVersion.test(row.active))
    throw Error("Invalid snapshot");
  const raw = await read(
    bucket,
    `snapshots/${geo.slice(0, 5)}/${geo}/${snapshot}/publication.json`,
    row.manifest_digest,
  );
  const manifest: Manifest = JSON.parse(new TextDecoder().decode(raw));
  if (
    manifest.schema_version !== "2.0" ||
    manifest.geography !== geo ||
    manifest.municipality_code !== site.city.code ||
    manifest.is_fixture !== false ||
    "publication" in manifest ||
    !Array.isArray(manifest.history) ||
    !Number.isFinite(Date.parse(manifest.generated_at)) ||
    manifest.release_id !== snapshot ||
    !Array.isArray(manifest.datasets)
  )
    throw Error("Wrong snapshot");
  const entries = manifest.datasets.map((entry) => {
    const role = Object.keys(site.series).find((k) => site.series[k] === entry.dataset_id);
    const detail = role ? roleDetails[role] : undefined;
    const domain = detail?.domain;
    if (
      !role ||
      !detail ||
      entry.status !== "published" ||
      (entry.source_dataset_ids !== undefined &&
        (!Array.isArray(entry.source_dataset_ids) ||
          !entry.source_dataset_ids.length ||
          entry.source_dataset_ids.some((id) => !/^[a-z0-9_]+$/.test(id)))) ||
      entry.domain !== domain ||
      !snapshotVersion.test(entry.release_id) ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      !Number.isSafeInteger(entry.size_bytes) ||
      entry.size_bytes <= 0 ||
      !/^(population|finance)\/[a-z0-9_]+\.json$/.test(entry.path) ||
      !entry.path.startsWith(domain + "/")
    )
      throw Error("Invalid dataset");
    return {
      ...entry,
      role,
      label: detail.label,
      detailPath: "/data/" + detail.slug + "/",
      href: "/data/v1/" + snapshot + "/" + entry.path,
    };
  });
  if (
    !entries.length ||
    new Set(entries.map((e) => e.role)).size !== entries.length ||
    new Set(entries.map((e) => e.path)).size !== entries.length
  )
    throw Error("Incomplete manifest");
  const features = availableFeatures(site, new Set(entries.map((e) => e.dataset_id)));
  const release = {
    release_id: snapshot,
    status: row.active === snapshot ? "active" : "archived",
    geography: geo,
    generated_at: manifest.generated_at,
  };
  return { manifest, entries, features, release };
}

export async function download(env: Storage, geo: string, id: string, entry: Entry) {
  const row = await env.DB.prepare(
    "SELECT object_key,digest,release_id FROM snapshot_files WHERE geography=? AND snapshot_id=? AND path=?",
  )
    .bind(geo, id, entry.path)
    .first<{ object_key: string; digest: string; release_id: string }>();
  const key = `releases/${geo.slice(0, 5)}/${geo}/${entry.domain}/${entry.release_id}/${entry.path.split("/")[1]}`;
  if (
    !row ||
    row.object_key !== key ||
    row.digest !== entry.sha256 ||
    row.release_id !== entry.release_id
  )
    throw Error("File index mismatch");
  const bytes = await read(env.DATA_BUCKET, key, row.digest);
  if (bytes.byteLength !== entry.size_bytes) throw Error("File index mismatch");
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (
    data.dataset_id !== entry.dataset_id ||
    data.release_id !== entry.release_id ||
    data.municipality_code !== geo.slice(3)
  )
    throw Error("Wrong dataset");
  return { bytes, data };
}

export type State = NonNullable<Awaited<ReturnType<typeof load>>>;
export type ManifestEntry = State["entries"][number];
