# ADR 0003　CHIKUNAI の配信単位と URL

**採用。** [Astro](0005-astro-react.md)を使う2つのアプリを独立して配信し、ホストと利用できるデータの範囲を分ける。

## 本番ホストとローカル起動

| アプリと設定 | 正規ホスト | ビルド | プレビュー |
|---|---|---|---|
| [Portal](../../apps/portal/wrangler.jsonc) | `www.chikunai.jp` | `npm run build:portal` | `npm run preview:portal`（4391） |
| [Municipality](../../apps/municipality/wrangler.jsonc) | `yokohama.chikunai.jp` | `npm run build:municipality` | `npm run preview:municipality`（4392） |

npm workspaces とルートのロックファイルを共有する。各アプリは台帳検証後に `astro build` を実行し、自身の `dist/server/wrangler.json` を使ってローカルWorkerを起動する。Portalに統計用D1・R2を接続しない。初回の準備は[日本語README](../../README.ja.md)を参照。

[CI](../../.github/workflows/ci.yml)は両アプリを検証し、本番配信や統計更新は行わない。

## URL と情報の境界

- プラットフォームの正規URLは https://www.chikunai.jp/ 。プロジェクト紹介、サービス一覧、利用案内を提供する。
- ネイキッドドメイン chikunai.jp は Cloudflare のリダイレクトルールで www への301専用とする。パスとクエリを保ち、条件はホストの完全一致とする。Worker の割り当ては行わない。
- 地域名はホスト、機能はパス、分析条件はクエリ、ページ内位置はフラグメントで表す。旧形式の #finance などはクライアントで読み替え、元の履歴を置換する。
- [地域解決処理](../../packages/domain/index.ts)は[横浜市の設定](../../municipalities/kanagawa/yokohama/municipality.json)からホストを解決する。両Workerとも `LOCAL_PREVIEW=1` のときだけ localhost とループバックを追加で受け付ける。
- 川崎市や神奈川県の追加時は、地域ごとのデータと権利、リリース、カタログ、表示文言、キャッシュの分離を先に実装する。未登録ホストには404を返し、横浜の値を代用しない。
- /data/ はライブラリ、/data/v1/ 以下は版付きファイル。新しい画面を足す場合は共有パス定義と直接アクセスのテストを更新する。

## 複数自治体への適用

[ADR 0006](0006-municipality-publication.md)に従い、公開を承認した自治体のホストを同じMunicipality Workerに割り当てる。台帳への登録だけでは配信を開始しない。ホストごとに公開できる機能と版を照合し、Portalの一覧、各サイトの正規URL、APIの対象が一致することを検証する。

## 本番反映前の確認

[公開手順](../deployment.md)と[配信先](../../ops/targets.json)を参照。開発用設定から本番へは配信しない。

Cloudflare アカウント、管理ゾーン、対象ホストの既存DNS、D1の実ID、R2、環境別の最小権限、公開データ、ロールバック手順を確認する。現在のD1 ID `chikunai-local`はローカル構成用であり、本番へ適用しない。DNS、証明書、301ルール、Worker 配信は別途承認後に設定・検証する。
