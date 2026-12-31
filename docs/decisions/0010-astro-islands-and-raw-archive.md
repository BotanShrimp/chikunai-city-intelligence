# ADR 0010　Astro Islands 化と非公開 R2 原本アーカイブ

**状態　採用（Phase 1〜4 でローカル実装・検証）。** [ADR 0005](0005-astro-react.md)・[ADR 0007](0007-prefecture-routing.md)・[ADR 0009](0009-regional-development.md) を更新・補強する。

## 背景

1. `apps/municipality` は移行の経緯により、`worker.ts → middleware.ts → [...path].astro → Municipality.astro → analysis/App.tsx` という5段構えになっており、Astro の外殻の中にクライアント側ルーター付きの React SPA を丸ごと抱え込む構造が残っていた。
2. 旧ホスト `yokohama.chikunai.jp` の直接配信を Worker 側で維持し続けたことで、`resolveMunicipality` やリダイレクト処理が複雑化していた。
3. 定期更新バッチ（`.github/workflows/update-data.yml`）が単一の排他グループ `chikunai-production` と `wrangler` サブプロセス（Node.js ビルド依存）および `actions/cache`（10GB 上限・7日失効）に依存しており、自治体増加やローカル分析環境（別リポジトリ）の原本取得に対応できなかった。

## 決定事項

### 1. 本来の Astro ファイルベースルーティング + React Islands

- 旧ホスト `yokohama.chikunai.jp` は Cloudflare Workers の対象から完全に削除する。1か月限定の移行リダイレクトは Cloudflare の Single Redirects ルールでのみ扱う。
- `apps/municipality/src/pages/` を URL と 1 対 1 に対応するファイルベースルーティングへ刷新する（`[...path].astro`・`Municipality.astro`・`analysis/App.tsx`・`analysis/main.tsx` を廃止）。
- 対話操作が不要なページ（県トップの枠、テーマ一覧、データセット詳細、このサイトについて）には React バンドルを送らない。
- 対話操作が必要な画面（ホームの探索グラフ、地域プロフィール、行政区比較、人口・世帯、財政、データライブラリ検索）だけを `src/islands/` の React Island として `client:load` でマウントする。
- 各 `.astro` ページは Astro SSR で初期要約・見出し・出典・メタデータを出力し、JavaScript 無効時でも主要情報を読めるようにする。
- サーバー層（`src/server/`）を 1 ファイル 1 責務へ分割する（`snapshot-store.ts`, `snapshot-api.ts`, `snapshot-summary.ts`, `snapshot-documents.ts`, `snapshot-page.ts`, `protection.ts`, `directory.ts`）。

### 2. 非公開 R2 原本アーカイブ（`chikunai-ci-raw-archive`）

- 公開配信用バケット（`chikunai-ci-data`）とは別に、再配布制約のある原資料も安全に隔離できる非公開バケット（`chikunai-ci-raw-archive`）を原本保存先とする。
- **Municipality Worker / Portal Worker には原本バケットのバインディングを絶対に付与しない。**
- オブジェクトキー規約：
  - 条件付き GET 用の最新版：`raw/{prefecture_slug}/{geography_id}/{domain}/latest/{filename}` と `{filename}.http.json`
  - 監査・再現用の不変版：`raw/{prefecture_slug}/{geography_id}/{domain}/by-sha256/{sha256}/{filename}` と `{filename}.http.json`
  - 県内共通・全国共通資料：`raw/{prefecture_slug}/shared/...` および `raw/national/...`
- `.http.json` メタデータ：`url`, `sha256`, `size_bytes`, `fetched_at`, `etag`, `modified`, `geography_id`, `domain`。
- 権限分離：バッチ用トークン（原本バケット R/W）とローカル分析用トークン（原本バケット Read-Only、公開 D1/R2 権限なし）を分ける。

### 3. 更新バッチの軽量化・都道府県並列化と将来の移行基準

- `pipelines/common/cloudflare_store.py` で R2（S3 互換 API + AWS SigV4 署名、標準ライブラリ + `httpx`）と D1（REST API）を Python から直接操作し、データ更新ジョブから Node.js / `wrangler` 依存を除去する。
- `.github/workflows/update-data.yml` は都道府県単位の `strategy.matrix`（`fail-fast: false`）と県単位の `concurrency.group`（`chikunai-data-${{ matrix.prefecture }}`）で並列実行する。
- `CHIKUNAI_RAW_BUCKET` 未設定時は既存の `actions/cache` へフォールバックし、段階移行を可能にする。
- 以下のいずれかに達した時点で、GitHub Actions から汎用コンテナジョブ基盤（Cloud Run Jobs 等）への移行を検討する：
  - 定期更新1回の総実行時間が 30〜45 分を超える
  - 対象が 3〜5 都道府県（100 自治体超）を超える
  - 県をまたぐ比較版バッチなど多段 DAG の依存管理が必要になる
