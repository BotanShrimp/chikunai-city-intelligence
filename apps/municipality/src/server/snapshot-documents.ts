import type { ManifestEntry } from "./snapshot-store.ts";
import type { SummaryRow } from "./snapshot-summary.ts";

export interface RouteLink {
  path: string;
  name: string;
}

export function buildLlmsText(
  cityName: string,
  origin: string,
  snapshotId: string,
  routes: RouteLink[],
  entries: ManifestEntry[],
  hasState: boolean,
): Response {
  const lines = [
    "# " + cityName + "｜CHIKUNAI 公開データガイド",
    cityName + "の公式サイトではない独立したプロジェクトです。",
    "公開版: " + (snapshotId || "未公開"),
    "## 公開API",
    origin + "/api/v1/releases/current",
    origin + "/api/v1/catalog",
    origin + "/api/v1/indicators",
    "## Markdown",
    ...routes
      .filter((route) => hasState && route.path !== "/about/")
      .map((route) => "- [" + route.name + "](" + origin + route.path + "index.md)"),
    "## データ",
    ...entries.map((entry) =>
      [
        "- [" + entry.label + "](" + origin + entry.href + ")",
        "データ版: " + entry.release_id,
        "SHA-256: " + entry.sha256,
        entry.period,
        entry.license_id === "CC-BY-4.0" ? "CC BY 4.0" : entry.license_id,
        entry.source_url,
      ]
        .filter(Boolean)
        .join(" | "),
    ),
    "欠損値はゼロではありません。統計の定義・単位・対象地域・基準日・暫定区分を保持し、データを引用するときは原資料と公開版を明記してください。",
    "住民基本台帳人口と推計人口、普通会計と一般会計、予算と決算を混同しないでください。市全体の財政を区に按分しないでください。",
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export function buildMarkdownResponse(
  title: string,
  origin: string,
  basePath: string,
  snapshotId: string,
  cityName: string,
  rows: SummaryRow[],
  routes: RouteLink[],
  visibleEntries: ManifestEntry[],
): Response {
  const blocks = [
    "# " + title,
    origin + basePath,
    "公開版 " + snapshotId,
    cityName + "の公式サイトではない独立したプロジェクトです。",
    ...rows.map(
      (row) =>
        "- " +
        row.label +
        "（" +
        row.period +
        "）: " +
        row.value +
        (row.note ? "（" + row.note + "）" : ""),
    ),
    ...(basePath === "/data/"
      ? [
          "## 公開ページ",
          ...routes
            .filter((route) => route.path !== "/about/")
            .map((route) => "- [" + route.name + "](" + origin + route.path + "index.md)"),
        ]
      : []),
    "## 出典とダウンロード",
    ...visibleEntries.map((entry) =>
      [
        entry.label,
        entry.period,
        entry.license_id === "CC-BY-4.0" ? "CC BY 4.0" : entry.license_id,
        entry.source_url,
        "データ版: " + entry.release_id,
        origin + entry.href,
      ]
        .filter(Boolean)
        .join(" | "),
    ),
  ];
  return new Response(blocks.join("\n\n"), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "no-store",
      Link: "<" + origin + basePath + '>; rel="canonical"',
    },
  });
}
