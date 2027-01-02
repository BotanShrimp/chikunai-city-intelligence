# CHIKUNAI CITY INTELLIGENCE

[English](README.md) · [ポータル](https://www.chikunai.jp/) · [横浜市版](https://kanagawa.chikunai.jp/yokohama/) · [データライブラリ](https://kanagawa.chikunai.jp/yokohama/data/)

**CHIKUNAI** は、神奈川県の市町村の統計を住民が自分で調べられるオープンソースプロジェクトです。最初の公開地域は横浜市と全18区です。人口や世帯数の変化を地域別に比べ、市の財政を調べ、グラフの根拠となる原資料までたどれます。

> CHIKUNAI は独立したプロジェクトです。横浜市やその他の行政機関の公式サービスではありません。

## 横浜市版の使い方

| 調べたいこと | 操作例 |
|---|---|
| 港北区の世帯数はどう変わった？ | [港北区の世帯数](https://kanagawa.chikunai.jp/yokohama/?ward=141097&metric=households)を開き、前年同月との違いを確認します。 |
| ほかの区と比べると？ | [港北区と西区を比較](https://kanagawa.chikunai.jp/yokohama/regions/compare/?compare=141097,141038)できます。最大4区まで選べ、選択を解除すると全18区が表示されます。 |
| 年齢構成はどう変わった？ | [人口・世帯](https://kanagawa.chikunai.jp/yokohama/population/?ward=141097)で地域を選び、市全体の長期推移や人口ピラミッドも確認できます。 |
| 市は何にお金を使った？ | [2025年度の普通会計歳出](https://kanagawa.chikunai.jp/yokohama/finance/?account=ordinary&year=2025&axis=nature)を開き、性質別と目的別を切り替えます。 |

[地域から探す](https://kanagawa.chikunai.jp/yokohama/regions/)と[テーマから探す](https://kanagawa.chikunai.jp/yokohama/themes/)のどちらからでも調べられます。選択条件はURLで共有できます。画面の数値は更新されるため、記事や調査で同じ数値を再現したい場合は、公開版IDと版別ファイルのURLも記録してください。

## データ7件と読み方

| 人口・世帯 | 市の財政 |
|---|---|
| [1889年からの市全体の年次推移](https://kanagawa.chikunai.jp/yokohama/data/population-annual/) | [一般会計の予算・決算](https://kanagawa.chikunai.jp/yokohama/data/general-account/) |
| [市・18区の月次推計人口と世帯数](https://kanagawa.chikunai.jp/yokohama/data/population-monthly/) | [普通会計の決算](https://kanagawa.chikunai.jp/yokohama/data/ordinary-account/) |
| [年齢別人口と高齢化率](https://kanagawa.chikunai.jp/yokohama/data/population-age/) | [全会計の市債現在高](https://kanagawa.chikunai.jp/yokohama/data/municipal-debt/) |
| [市・区別の人口動態](https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/opendata/jinko-dotai-tsuki.html) | |

人口動態を含む版では「人口・世帯」で「人口増減の要因」「増減の地域比較」を選べます。月次は2016年1月から、暦年は12か月そろった年だけです。人口1,000人当たりの分母は月次推計人口の期首値です。最新人口の表示は従来どおり最新月を使います。社会増減には市外移動差、市内他区との移動差、その他増減を含みます。国勢調査の基準改定などで推計人口の差と届出による増減が一致しない場合は両方を表示します。

- 国勢調査を基準とする推計人口と住民基本台帳人口は別の指標です。時点を比較する際は基準となる国勢調査と暫定値の表示を確認してください。
- 高齢化率は65歳以上の人口を年齢が判明した人口で割って求めます。年齢不詳の人数を明示し、欠損値をゼロに置き換えません。
- 財政は市全体の統計です。市の金額を区に按分せず、一般会計と普通会計、当初予算と決算を区別します。
- 目的別と性質別は同じ歳出を異なる切り口で分類しています。両者を合算したり、使途を特定できない一般財源と個別の支出を直接結び付けたりしません。

## データの取得と引用

[カタログ](https://kanagawa.chikunai.jp/yokohama/api/v1/catalog)で出典を、[指標辞書](https://kanagawa.chikunai.jp/yokohama/api/v1/indicators)で定義や単位を確認できます。以下は curl と jq を使い、現行の公開版IDを一度取得して、その版の月次データを保存する例です。

```sh
base=https://kanagawa.chikunai.jp/yokohama
id=$(curl -fsS "$base/api/v1/releases/current" | jq -er '.release.release_id') &&
  curl -fsS "$base/data/v1/$id/population/population_ward_monthly.json" -o "population-$id.json"
```

`GET /api/v1/releases/{id}` で指定版のマニフェストを取得できます。ダウンロードしたファイルのSHA-256は、`manifest.datasets` の該当項目と照合できます。対象期間、原資料、ライセンスもここに記録されています。原資料を取得した日時と、提供元が資料を更新した日は区別してください。

[Markdown一覧](https://kanagawa.chikunai.jp/yokohama/data/index.md) · [AI向け案内](https://kanagawa.chikunai.jp/yokohama/llms.txt) · [API稼働状況](https://kanagawa.chikunai.jp/yokohama/api/v1/health)

## アーキテクチャ

ポータルと自治体サイトを別々のCloudflare Workersで配信します。Astroがリクエストごとに初期HTMLとメタデータを生成し、Reactが地域や年度の選択、URL、グラフの代替表を連動させます。グラフはブラウザ上でApache EChartsが描画します。両アプリでTypeScriptを使い、自治体サイトにはTailwind CSSも導入しています。

```mermaid
flowchart LR
  Browser --> Portal["www.chikunai.jp · Astro"]
  Browser --> City["kanagawa.chikunai.jp/yokohama/ · Astro + React"]
  City -->|カタログ・版別ファイル対応表| D1[(D1)]
  City -->|版別JSON| R2[(R2)]
  Sources["横浜市オープンデータ"] --> Batch["GitHub Actions · Python + DuckDB"]
  Batch -->|検証済みファイルとマニフェスト| R2
  Batch -->|検証後に公開版を切替| D1
```

ポータルは統計用のD1・R2に接続しません。自治体Workerはホスト名を照合し、D1の対応表から公開ファイルを特定します。R2の `releases/{prefectureId}/{geography}/{domain}/{id}/` 以下に保存した版別ファイルは上書きしません。初期HTMLに版IDがあれば、Reactも同じ版を取得します。

| ディレクトリ | 役割 |
|---|---|
| [apps/portal](apps/portal/) | 自治体一覧、プロジェクト紹介 |
| [apps/municipality](apps/municipality/) | Astroページ、React分析画面、Markdown、API v1 |
| [packages](packages/) | 型・検証、地域判定、セキュリティヘッダー、横浜市固有の定義 |
| [municipalities](municipalities/) · [schemas](schemas/) | 自治体設定、[地域台帳](schemas/geographies.json)、利用条件、分析モデル |
| [pipelines](pipelines/) | 原資料の検出・取得、正規化、検証、公開版の生成 |
| [migrations](migrations/) · [scripts](scripts/) · [ops](ops/) | DB構築、ローカル反映、配信設定 |
| [tests](tests/) · [docs](docs/README.md) | ブラウザテスト、互換性検査、設計判断、運用手順 |

## ローカル開発

Node.js 24、npm workspaces、Python 3.14、uvを使用します。クローン後はリポジトリ直下でコマンドを実行してください。プレビューにはWranglerのローカルD1・R2を使うため、本番の認証情報は不要です。

```sh
git clone https://github.com/BotanShrimp/chikunai-city-intelligence.git
cd chikunai-city-intelligence
npm ci
uv sync --locked
npm run setup:local
npm run build
```

### 実データを準備する

原資料と生成済みの統計はGit管理の対象外です。アプリのビルドだけではグラフに数値が入りません。初回はネットワークに接続して次のコマンドを実行し、横浜市の公開資料から一意の版IDを持つローカル版を生成します。対応する原資料が `data/raw/` に、検証済みの版が `data/marts/production/` にある場合は、この生成手順を省略できます。

```sh
id="$(date -u +%Y%m%dT%H%M%SZ)-$(node -p "require('node:crypto').randomBytes(4).toString('hex')")"
uv run --locked python -m pipelines.jobs.build_release \
  --release-id "$id" --output-dir data/marts/production
```

プレビューを停止してから、次のコマンドで原資料と生成物を検証し、ローカルD1・R2に反映します。`production` はローカルの保存先名です。検証に失敗した場合は現在の版を維持し、エラーに示された原資料や統計定義を確認してください。

```sh
npm run storage:local -- apply
npm run storage:local -- check
```

### プレビューを起動する

別々のターミナルで起動し、それぞれ Ctrl+C で停止します。ソースを変更した場合は対象アプリを再ビルドし、プレビューを再起動してください。

| アプリ | ビルド | 起動 | ローカルURL |
|---|---|---|---|
| Portal | `npm run build:portal` | `npm run preview:portal` | [自治体一覧](http://127.0.0.1:4391/) |
| Municipality | `npm run build:municipality` | `npm run preview:municipality` | [神奈川県トップ](http://localhost:4392/) |

[港北区プロフィール](http://kanagawa.localhost:4392/yokohama/regions/kohoku/)や[ローカルの公開版情報](http://kanagawa.localhost:4392/yokohama/api/v1/releases/current)を確認できます。canonicalや引用用のリンクには公開URLを使っています。ローカル版のダウンロードを確認する場合は、同じパスをローカルホストで開いてください。

### 都道府県別URLをローカルで確認する

上記と同じプレビューで県ホストのURLを確認できます。Chromiumで次のリンクを開きます。追加のDNS設定は不要です。

| 確認先 | プレビューURL |
|---|---|
| 全国Portalから県別URLへ | [www.localhost:4391](http://www.localhost:4391/) |
| 神奈川県の市町村検索・公開状況 | [kanagawa.localhost:4392](http://kanagawa.localhost:4392/) |
| 横浜市 | [横浜市トップ](http://kanagawa.localhost:4392/yokohama/) · [青葉区](http://kanagawa.localhost:4392/yokohama/regions/aoba/) |
| API v1 | [横浜市の公開版](http://kanagawa.localhost:4392/yokohama/api/v1/releases/current) |

[localhost:4392](http://localhost:4392/) も神奈川県トップです。市全体のプロフィールは [横浜市トップ](http://localhost:4392/yokohama/) に統合しました。旧単独ホスト（`yokohama.chikunai.jp` / `yokohama.localhost`）は Worker の対象外で、本番の旧ホストは Cloudflare Redirect Rules で転送します。県トップでは県内33市町村を名称・読み・団体コードで検索し、種別・公開状況・テーマで絞り込めます。台帳への登録、公開版の有無、未対応を区別します。県自身の統計・県内比較・未登録自治体は404です。横浜市のcanonicalは県ホストの `/yokohama/` 配下です。実データを用意したらプレビューを停止し、`npm run test:release` で県ホスト配下のHTML、Markdown、API、版別JSONを照合します。

### 県別の設定と取得処理を追加する

1. `schemas/geographies/<県>.json` を編集し、`uv run --locked python -m pipelines.jobs.build_geographies` で全国版を生成します。
2. `municipalities/<県>/<自治体>/municipality.json` に機能・系列を定義します。配信対象だけを県の `prefecture.json` に列挙し、`npm run registry` で登録一覧を再生成します。県ホストの本番配信には別途承認が必要です。 県ページの公式統計リンクと市町村一覧の出典は `prefecture.json` の `portal` に設定できます。任意の市町村一覧は `portal/directory.json`、県ページの画像は `portal/hero.svg`、総合ポータルの自治体カードの画像は自治体ディレクトリの `service-hero.svg` に置きます。
3. `schemas/datasets/<県>/<自治体>/` に出典・許諾を登録し、`pipelines/sources/<県>/<自治体>/` に取得処理を置きます。県の `registry.py` で地域ID・受付分野・資料・出力を対応付けます。[神奈川県の実装](pipelines/sources/kanagawa/registry.py)と[設計書](docs/architecture.md)を参照してください。
4. 統合ジョブの `--geography-id` で地域を、`--domain` で分野を指定できます。省略時は横浜市の全分野です。分野別の試験には専用の `--output-dir` を指定し、全件を扱うローカル版と分けてください。

## テストと検証

初期設定とビルド後、両プレビューを停止してから実行します。`test:e2e` と `test:full` は本番と同じ画面を使い、隔離したローカルDBとテスト用データで検証します。実データは不要です。

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:compat
uv run --locked ruff check pipelines
uv run --locked ruff format --check pipelines
uv run --locked pytest
npx playwright install chromium
npm run test:e2e
npm run test:full
npm run check:workers
```

- `npm run test:release` は反映済みの実データでHTML、Markdown、版別ダウンロード、グラフを確認します。`check:workers` の後に `npm run test:deployment` を実行すると、両アプリの配信候補をローカルで検証できます。
- `npm run rebuild:local` はキャッシュ済み原資料から7件をオフラインで再計算します。出力先は `data/staging/rebuild/` で、現行版は変更しません。`npm run rebuild:local -- --install` で生成済みローカル版を更新できます。
- `npm run storage:local -- apply` と `npm run storage:local -- check` は、同じローカルD1・R2で[自治体別の保存と復旧](docs/architecture.md)を検証します。反映した版はプレビューでも使います。
- 自治体版の取り込み後、`npm run build` と `npm run test:snapshots` で横浜市のデータを使って共通画面・API・SEOを検証します。
- `npm run check:rollback` はローカルの現行版と前版を使い、統計の公開と復旧をメモリ上で検証します。[運用手順](docs/deployment.md)を参照してください。
- ローカル分析には `uv run --locked python -m pipelines.jobs.build_analytics --root data/marts/production --city yokohama` を使えます。`data/staging/analytics/{id}/` に生成するParquetは公開APIの対象外です。[地域・統計モデル](docs/decisions/0004-shared-geography.md)も参照してください。

## 運用

| ワークフロー | 実行条件と処理 |
|---|---|
| [Verify CHIKUNAI](.github/workflows/ci.yml) | push・プルリクエスト時に本番認証情報を使わず、検査・ビルド・テストを実行します。 |
| [Deploy CHIKUNAI](.github/workflows/deploy.yml) | 手動実行専用です。承認済みのmainのコミットSHA、CI成功、データの事前検査を条件に、自治体サイトを配信・検証してからポータルを配信します。 |
| [Update municipal data](.github/workflows/update-data.yml) | 人口は毎週火曜07時23分、財政は毎月1日10時41分（日本時間）に確認します。手動でも実行できます。 |

公開せずに全分野の差分を確認するには、GitHub Actionsの **Update municipal data → Run workflow** で `main` を選び、`domain` を `all`、`publish` をオフにします。キャッシュを使わず取得する場合は `full_download` をオンにします。復旧用の入力欄は空にし、通知テストはオフにしてください。

原資料のURLとSHA-256を比較し、対象期間や行数が減っていれば公開を止めます。分野別の更新でも他方のデータを再検証し、7件を一つの版にまとめます。原資料に変更がなければ現行版を維持します。変更分野だけを保存し、自治体版を公開します。横浜市APIは7件を同じ版IDで返します。定期公開にはproduction環境で `CHIKUNAI_DATA_WRITES` と `DATA_AUTO_PUBLISH` の両方が `true` であることが必要です。本番配信や更新中断時の対応は[運用・復旧手順](docs/deployment.md)を参照してください。

## 今後の展開とライセンス

現在の公開対象は横浜市と18区です。神奈川県内のほかの市町村については、定義の比較可能性、利用条件、原資料の整備状況を確認しながら対象を広げます。[提案書](PROPOSAL.md)・[アーキテクチャ設計書](docs/architecture.md)・[配信構成](docs/decisions/0003-chikunai-workers.md)・[Astro採用の経緯](docs/decisions/0005-astro-react.md)を参照してください。

独自のコード、スキーマ、文書には[Apache License 2.0](LICENSE)を適用します。[NOTICE](NOTICE)も参照してください。横浜市の公開データ7件はCC BY 4.0です。再利用の際は横浜市の出典、原資料とライセンスへのリンク、加工内容を明記し、[データセット台帳](schemas/datasets/)で個別の利用条件を確認してください。
