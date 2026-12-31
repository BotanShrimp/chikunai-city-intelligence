# @chikunai/municipality

都道府県ホスト（`<県>.chikunai.jp`）と自治体パス（`/<自治体slug>/...`）を配信する **Astro ファイルベースルーティング + React Islands** Cloudflare Worker。

> 旧単独ホスト（`yokohama.chikunai.jp`）は Worker の対象外（Cloudflare Single Redirects で転送）。

## リクエストの流れ

```text
worker.ts                    # セキュリティヘッダー / 静的資産 / 県直下ルート / 正規URL 308リダイレクト
  └─ /api/*・/data/v1/*      # server/snapshots.ts → server/snapshot-api.ts (Edge Cache + ETag + 304)
  └─ HTML / Markdown / SEO   # src/middleware.ts → src/pages/
                               ├─ index.astro                                 (県トップ: Vanilla JS 検索のみ)
                               ├─ [municipality]/themes/index.astro           (純粋 Astro・React JS ゼロ)
                               ├─ [municipality]/data/[dataset]/index.astro   (純粋 Astro・React JS ゼロ)
                               ├─ [municipality]/about/index.astro            (純粋 Astro・React JS ゼロ)
                               ├─ [municipality]/index.astro                  (+ OverviewIsland client:load)
                               ├─ [municipality]/regions/index.astro          (+ RegionProfileIsland client:load)
                               ├─ [municipality]/regions/[ward]/index.astro   (+ RegionProfileIsland client:load)
                               ├─ [municipality]/regions/compare/index.astro  (+ WardCompareIsland client:load)
                               ├─ [municipality]/population/index.astro       (+ PopulationIsland client:load)
                               ├─ [municipality]/finance/index.astro          (+ FinanceIsland client:load)
                               └─ [municipality]/data/index.astro             (+ DataLibraryIsland client:load)
```

## ディレクトリ構成

| パス                                   | 役割                                                                                          |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| `src/layouts/MunicipalityLayout.astro` | 共通 `<head>`・ヘッダー・4主ナビ・非公式注記・パンくず・`noscript` 要約表・出典・フッター     |
| `src/islands/`                         | 各ページ専用の React Islands（対話グラフ・絞り込み・比較表）                                  |
| `src/analysis/features/`               | 統計分析コンポーネント本体（ECharts + 代替表）                                                |
| `src/server/snapshots.ts`              | リクエスト検証と `protection.ts` 経由のディスパッチ                                           |
| `src/server/snapshot-store.ts`         | D1 ポインタ照合と R2 `publication.json` / データ JSON の読取・SHA-256 検証                    |
| `src/server/snapshot-api.ts`           | `/api/v1/health`, `/api/v1/catalog`, `/api/v1/indicators`, `/api/v1/releases/*`, `/data/v1/*` |
| `src/server/snapshot-summary.ts`       | 初期 HTML / Markdown 用の最新値サマリー行（`SummaryRow[]`）の構築                             |
| `src/server/snapshot-documents.ts`     | `/llms.txt`・`/ai`・各ページ `index.md` の生成                                                |
| `src/server/snapshot-page.ts`          | パンくず・SEO（`head`）・表示対象データセットの組み立て                                       |
| `src/server/protection.ts`             | Edge Cache・レート制限（`geographyId:IP`）・構造化エラーログ `report()`                       |
| `src/server/directory.ts`              | 県トップ用の公開状況一覧（D1 1クエリ + R2 最大6並列 + 障害隔離）                              |

## ローカル確認 URL（`LOCAL_PREVIEW=1`）

- 神奈川県トップ：`http://localhost:4392/` または `http://kanagawa.localhost:4392/`
- 横浜市：`http://kanagawa.localhost:4392/yokohama/`（または `http://localhost:4392/yokohama/`）
- 青葉区：`http://kanagawa.localhost:4392/yokohama/regions/aoba/`
- API：`http://kanagawa.localhost:4392/yokohama/api/v1/releases/current`
