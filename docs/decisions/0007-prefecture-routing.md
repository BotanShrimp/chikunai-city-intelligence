# ADR 0007　都道府県別ホストと地域URL

**状態　採用。** [ADR 0003](0003-chikunai-workers.md)と[ADR 0006](0006-municipality-publication.md)の自治体選択方法を改訂する。正規URLは県ホストの自治体パスとする。

## 背景と選択

自治体別ホストでは市町村の追加ごとにホスト登録が必要になる。全国単一ホストへの集約も検討したが、全国の案内と地域統計を別のWorkerで運用する境界を維持したい。都道府県単位でホストを登録し、県内の探索と比較を同じホストに置く。ホストごとのサイトマップと公開検査が必要になる。

## 決定

全国Portalは `www.chikunai.jp` に残し、D1・R2への直接アクセスを与えない。全都道府県の配信は既存のMunicipality Workerが担う。初回対象は `kanagawa.chikunai.jp` のみ。以下は同ホスト内の設計例で、台帳への登録だけでは公開しない。

| パス | 対象と公開単位 |
|---|---|
| `/` | 県内の地域検索・対応状況。県自身の統計版がなくても表示できる |
| `/prefecture/` | 神奈川県自身の統計版 |
| `/yokohama/`、`/kawasaki/` | それぞれの市の統計版 |
| `/yokohama/regions/aoba/`、`/yokohama/regions/compare/` | 横浜市の版を使う区プロフィールと市内比較 |
| `/compare/` | 県内の自治体間比較。対象と条件を固定した比較版 |

県・市区町村の統計ページでは、各ベースパスに `population/`、`finance/`、`themes/`、`data/`、`api/v1/`、`data/v1/` 等を連結する。例は `/yokohama/api/v1/releases/current` と `/prefecture/finance/`。県内比較のAPIは `/compare/api/v1/` 配下に確保する。全国比較は将来の別機能とする。

ホストを完全一致で照合し、先頭セグメントを予約経路または県内の公開自治体として解決する。トップ階層の予約名は `prefecture`、`compare`、`municipalities`、`themes`、`data`、`api`、`about`、`search`、`assets`、`_astro` とする。行政区の階層では `compare` を予約する。予約は提供開始を意味しない。未知のホスト、所属違い、未公開経路は404、不正な分析条件は400。クエリから公開主体を変更できない。

## 転送と復旧

旧ホストからの転送は Cloudflare Redirect Rules が担う。パスとクエリを保持し、横浜市は `https://kanagawa.chikunai.jp/yokohama/` 配下へ転送する。旧HTMLの転送を必須とする。廃止済みのAPI、版別JSON、Markdown、AI案内、サイトマップは外部ルールで転送してもよいが、404/410も許容する。Worker は旧ホストを受け付けない。開発時のループバックはローカルプレビューに限る。

正規URLでAPI v1の形式、版別ファイルのハッシュ、HEAD、ETag、304を検証する。旧URLは転送先を追跡せずステータスと Location を検査する。廃止済みの機械可読経路は404/410でも正常と判断する。ブラウザのフラグメントはサーバーに送られないため、旧ハッシュの復元は引き続きクライアント側で行う。

転送の障害時はルールとWorkerの対応を確認する。旧ホストで直接配信するには対応する旧Worker版も必要になる。配信経路の復旧で統計版を変更しない。
