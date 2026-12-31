declare namespace Cloudflare {
  interface Env {
    LOCAL_PREVIEW?: string;
    ASSETS: Fetcher;
    DB: D1Database;
    READ_LIMIT: RateLimit;
    DATA_BUCKET: R2Bucket;
  }
}
type Env = Cloudflare.Env;
declare namespace App {
  interface Locals {
    parentPortal?: { href: string; label: string };
    site: import("@chikunai/domain").Municipality;
    prefix: string;
    localPath: string;
    prefecture?: (typeof import("@chikunai/domain").prefectures)[number];
    snapshot?: import("./server/snapshots").SnapshotPage;
  }
}
