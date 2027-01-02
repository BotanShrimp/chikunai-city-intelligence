# CHIKUNAI アーキテクチャ設計書

CHIKUNAIは、自治体への入口となるPortalと、統計を調べるMunicipalityを別々のCloudflare Workersで配信する。現在の対象は横浜市と18区。自治体間比較は将来の計画である。

両アプリはAstroの `output: "server"` と `@astrojs/cloudflare` を使う。Astroが初期HTMLを生成し、Reactが利用者の操作に応じてグラフや表を更新する。

[要件](../PROPOSAL.md) · [ドキュメント一覧](README.md) · [本番運用](deployment.md)

## 1. 設計判断

| 判断の記録                                                      | 採用した構成                             | 目的と拡張方針                                                               |
| --------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------- |
| [ADR 0001](decisions/0001-mvp-architecture-and-data-sources.md) | Workers、D1、R2、Python、DuckDB          | 事前集計でリクエストごとの処理を減らし、根拠を追跡できる版を配信する         |
| [ADR 0002](decisions/0002-information-architecture.md)          | 地域とテーマの入口、共有URL              | 地域階層に応じて区比較などの機能を出し分ける                                 |
| [ADR 0003](decisions/0003-chikunai-workers.md)                  | ホスト別の配信                           | Portalに自治体の統計ストレージ権限を与えない                                 |
| [ADR 0004](decisions/0004-shared-geography.md)                  | 地域台帳、観測モデル、不変JSON、API v1   | 将来の比較では各自治体の対象期間と採用版を固定する                           |
| [ADR 0005](decisions/0005-astro-react.md)                       | Astro、React、ECharts                    | 本文を初期HTMLで提供し、分析条件をグラフと表で共有する                       |
| [ADR 0006](decisions/0006-municipality-publication.md)          | 共有D1・R2と自治体別の公開版             | 分野の更新を自治体単位で反映し、他自治体と独立して復旧する                   |
| [ADR 0007](decisions/0007-prefecture-routing.md)                | 都道府県ホストと地域パス                 | 探索、県統計、市区町村統計、比較を分離                                       |
| [ADR 0008](decisions/0008-geography-hierarchy.md)               | 全国の地域階層                           | 所属と公開単位を区別し、既存IDを保持                                         |
| [ADR 0009](decisions/0009-regional-development.md)              | 県別開発と資料取得                       | 地域固有の変換を共通の検証・公開から分離                                     |
| [ADR 0010](decisions/0010-astro-islands-and-raw-archive.md)     | Astro Islands と非公開 R2 原本アーカイブ | ファイルルーティング化、旧ホスト廃止、バッチの都道府県並列化と Node 依存除去 |

## 2. システム境界

```mermaid
flowchart TD
  Browser[利用者・検索エンジン] --> Portal[Portal / Astro]
  Browser --> Site[Municipality / Astro]
  Site -->|公開ポインタ・辞書| D1[(D1)]
  Site -->|版を固定して読取| R2[(R2)]
  Sources[横浜市の原資料] --> Batch[Python + DuckDB]
  Batch --> Publish[GitHub Actionsで検証・公開]
  Publish -->|検証済みファイルとmanifest| R2
  Publish -->|読み戻し後に公開版を更新| D1
```

- Portalは `www.chikunai.jp` を担当する。配信対象の台帳から機能を登録した自治体の名称、リンク、提供テーマを生成する。比較導入後もD1・R2には直接接続しない。
- Municipalityは登録済みの自治体ホストを担当し、ページ、公開API、Markdownを同じデータ参照処理から返す。自治体別にWorkerを複製しない。
- 横断比較を導入時は、Municipality側に比較結果専用の読取経路を設ける。Portalからは固定された接続先と許可された指標だけを指定する。接続先のホストと経路は導入前にADRで確定する。各自治体のAPIを閲覧時に全件呼び出さない。
- バッチは正規化・集計・検証を担当する。[本番公開処理](../pipelines/jobs/production.py)と[ローカル反映処理](../scripts/storage-local.mjs)を分け、ブラウザに認証情報を渡さない。

単一のコードベース内で責務を分ける。API単独の配信頻度、負荷、障害範囲が独立した場合に限り、専用Workerへの分離を再検討する。

## 3. コードの配置と依存方向

```text
apps/
  portal/                    Astro、全国ポータル（自治体への入口）
  municipality/              Astro、都道府県ポータル・自治体ページ、API・React Islands
    src/pages/               ファイルベースルーティング（県トップ、自治体画面、API、Markdown）
    src/islands/             対話操作が必要な画面向けの React Islands（client:load）
    src/analysis/            Reactコンポーネント、ECharts、URLと選択状態、共通スタイル
    src/server/              スナップショット参照、公開API、要約・Markdown・SEO生成、読み取り制限
packages/
  contracts/                 自治体設定と地域の型
  domain/                    地域解決、指標定義、表示可能な機能の判定
  ui/                        両サイト共通のセキュリティヘッダー、SEO、サイトマップ
municipalities/kanagawa/
  prefecture.json            県ID、将来のホスト、明示登録した自治体ID
  portal/                    県トップ用の市町村名簿
  yokohama/                  自治体の機能設定、データセット系列定義、静的資産
schemas/                     地域台帳、JSON Schema、分析SQL
schemas/datasets/kanagawa/yokohama/  資料台帳と国勢調査基準
pipelines/
  sources/kanagawa/registry.py       地域ID、資料、出力と取得関数の対応
  sources/kanagawa/yokohama/         取得先、解析、DuckDB集計、資料固有の検証
  common/、validation/、jobs/        共通通信、R2/D1クライアント、検証、統合、公開
migrations/                  D1のスキーマ変更
tests/                       e2e、compat、release、snapshots、台帳・ストレージの検証
docs/decisions/              設計判断の履歴
```

npm workspacesでアプリと共有パッケージを管理し、Pythonはuvのロックファイルを共有する。共通化する対象が生じた時点でパッケージを作る。アプリ同士の直接importは禁止し、共有処理はパッケージ側に置く。domainはUIやCloudflareに依存しない。D1・R2へのアクセスは自治体サイトのサーバー側に限定する。

地域の識別子と区の並びは[地域台帳のテスト](../pipelines/test_geography.py)で確認する。自治体間の比較可否の検証は今後追加する。

## 4. 自治体の識別と機能の選択

[都道府県別台帳](../schemas/geographies/)を正本とし、[全国版](../schemas/geographies.json)を生成する。横浜市の内部IDは `jp-141003`、自治体コードは文字列の `141003`、slugは `yokohama`。用途を分け、名称やslugを統計の結合キーに使わない。市町村と東京特別区の親は都道府県、行政区の親は市。横浜市の親は神奈川県（`jp-140007`）。有効期間は開始日を含み終了日を含まない。基準日の既定値はUTCの当日。

[横浜市の設定](../municipalities/kanagawa/yokohama/municipality.json)では、機能名と各系列のデータセットIDを対応付ける。人口・財政の7件は[共通データセット定義](../packages/domain/datasets.ts)とD1で管理する。

```json
{
  "geographyId": "jp-141003",
  "hostname": "yokohama.chikunai.jp",
  "features": ["population", "finance", "regionComparison"],
  "extensions": [],
  "series": {
    "monthly": "yokohama_population_household_monthly_ward",
    "annual": "yokohama_population_household_annual_city",
    "age": "yokohama_population_by_age_annual_ward",
    "general": "yokohama_general_account",
    "ordinary": "yokohama_ordinary_account",
    "debt": "yokohama_municipal_debt_by_account"
  }
}
```

### 4.1 共通化の範囲と残る作業

| 境界 | 現行                                                                                                                                                                                                                                                                                                                                                 | 県内展開に向けた変更                                                                                   |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 地域 | [TypeScript](../packages/domain/index.ts)は[明示した配信対象](../municipalities/index.ts)だけを登録。[Python](../pipelines/common/geography.py)と[DuckDB](../schemas/analytics.sql)も都道府県・市町村・特別区・行政区に対応                                                                                                                          | 基準日時点の有効性、コード、所属を同一の台帳で検証                                                     |
| 配信 | [Worker](../apps/municipality/worker.ts)が登録ホストを解決し、[共通処理](../apps/municipality/src/server/snapshots.ts)で自治体版の経路と画面生成を扱い、[ストレージ](../apps/municipality/src/server/snapshot-store.ts)、[API](../apps/municipality/src/server/snapshot-api.ts)、[読み取り制限](../apps/municipality/src/server/protection.ts)を分離 | 県・自治体の増加時も同一Workerと共通処理のまま配信対象を追加                                           |
| 表示 | [Portal](../apps/portal/src/pages/index.astro)と[共通レイアウト](../apps/municipality/src/layouts/MunicipalityLayout.astro)・`pages/[municipality]/`のファイルベースルーティングを使用                                                                                                                                                               | 自治体ごとに公開系列に応じたReact Islandsだけをマウント。新しい自治体に横浜市の指標辞書を流用しない    |
| 資料 | [公開検証](../pipelines/validation/release.py)は横浜市の7件が前提                                                                                                                                                                                                                                                                                    | 必須系列、原資料、許諾、期間と検証規則を自治体・分野ごとに登録。列変換や市債の照合例外は対象資料に限定 |

### 4.2 機能の公開判定

`availableFeatures` は対象自治体の検証済みデータセットIDと設定を照合する。人口は月次・年次・年齢別のいずれか、財政は一般会計・普通会計・市債のいずれか、区比較は人口機能と月次系列、有効な2区以上を必要とする。共通画面とAPIでは、公開版から利用可能な系列を判定する。未提供のテーマはナビゲーションとサイトマップから除外し、直リンクも404とする。Portalは配信対象の設定だけを見るため、公開版の準備後に対象を登録する。

1. ビルド時に地域IDの存在、ホスト重複、地域の有効期間、機能名、拡張モジュールの登録を検査する。
2. リクエスト時はURLのhostnameを許可リストと完全一致で照合する。未知のホストはデータ取得前に404を返す。開発用ホストは本番の一覧に含めない。
3. 解決した自治体と有効な下位地域だけを要求単位で保持する。モジュール全体に横浜市のプロフィールを固定しない。別自治体の区コードを受け付けない。
4. 設定、地域構造、許諾、公開manifestの必要系列がすべてそろう機能だけを公開する。メニューと直リンクに同じ判定を適用する。一時的な取得失敗は未提供と区別して再試行を案内する。
5. 独自機能はビルド時に登録したモジュールから選ぶ。URLや設定文字列をそのまま動的importのパスにしない。

**追加例**　下位行政区のない市に月次人口を追加するときは、台帳・県内の配信パス・出典を登録し、共通の取得処理を適用する。列や定義が異なる場合だけ変換処理を追加する。市の推移は表示し、区比較は公開しない。港湾のような独自分析は別の資料契約と画面で追加し、人口ページに自治体名による分岐を増やさない。

### 4.3 都道府県別配信とURLルーティング

Municipality Worker は[本番配信先](../ops/targets.json)に登録した都道府県ホスト（例： `https://kanagawa.chikunai.jp/`）を配信し、県ごとの Worker や統計ストレージは作らない。正規URL は、 `<県ホスト>/<自治体slug>` （例： `https://kanagawa.chikunai.jp/yokohama/`）とする。

[Worker](../apps/municipality/worker.ts)と[Astroミドルウェア](../apps/municipality/src/middleware.ts)は `packages/domain` の解決規則を共有する。ホストの完全一致を確認したうえで、県トップ・共通静的資産・地域パスを振り分け、未知のホスト・他県の市・他市の区は統計を読み取る前に 404 で拒否する。

| 神奈川県ホストの例         | 役割                     | 統計版を選ぶキー             |
| -------------------------- | ------------------------ | ---------------------------- |
| `/`                        | 県内の公開一覧           | 統計版の選択なし             |
| `/yokohama/`               | 横浜市のトップ           | 横浜市ID                     |
| `/yokohama/regions/nishi/` | 横浜市の版から西区を選択 | 横浜市ID                     |
| `/prefecture/finance/`     | 県自身の財政             | 県ID                         |
| `/compare/`                | 県内比較                 | 県と比較条件に対応する比較版 |

**県トップと市町村名簿** [県トップ](../apps/municipality/src/Prefecture.astro)は[J-LISの団体コード一覧](https://www.j-lis.go.jp/spd/code-address/kantou/cms_13514181.html)に基づく[市町村名簿](../municipalities/kanagawa/portal/directory.json)（県直下の市町村のみ、行政区は別自治体として数えない）と地域台帳を[公開状況の判定](../apps/municipality/src/server/directory.ts)で照合する。台帳外は「未対応」、台帳内で公開版がなければ「登録済み」、検証済みの公開版と機能設定が一致した場合は「公開済み」、読み取り制限や検証失敗時は「確認不能」と表示する。一覧生成時は統計 JSON 本体を読まない。

- ベースパスとキャッシュは、要求ごとに県ID＿公開主体ID・下位地域ID・ベースパス（`locals.prefix`）・残りのパス（`locals.localPath`）を保持する。Astroのページ、React Islands（`#city-shell` の `data-prefix`）、API、Markdown、SEO、Portal のリンクは同じ URL 生成規則を使う。共有キャッシュのキーには元のホストと地域パスを残す。
- ローカル開発のホストは、`LOCAL_PREVIEW=1` の時だけ、`<県slug>.localhost`、`localhost`、および Portal の `www.localhost` を許可する。

## 5. HTMLと対話型分析

| 対象                           | 生成方式                | データと操作                                                      |
| ------------------------------ | ----------------------- | ----------------------------------------------------------------- |
| Portalトップ                   | Astroでリクエスト時生成 | 自治体サイトへの案内を表示                                        |
| 自治体トップ、地域、データ詳細 | リクエスト時生成        | ホストと公開版を確定し、本文・出典・canonical・構造化データを生成 |
| 人口、財政、比較               | リクエスト時生成とReact | 初期要約をHTMLに含め、連動する操作を一つのReact領域にまとめる     |
| 統計JSON、Markdown             | HTTPエンドポイント      | 同じ版のデータを用途別に整形。画面のHTMLから抽出しない            |

固定記事の静的生成は将来の選択肢とする。ホストによって内容が変わる同一パスを共通の静的HTMLにしない。

[Astro のファイルベースルーティング](../apps/municipality/src/pages/)が初期要約・出典・SEO を HTML で返す。対話操作が必要な画面だけ、[React Islands](../apps/municipality/src/islands/)（`client:load`）をマウントする。テーマ一覧・データセット詳細・このサイトについては純粋な Astro のみで React バンドルを送らない。CSP の `script-src` に `unsafe-inline` を追加せず、[`worker.ts`](../apps/municipality/worker.ts) の `HTMLRewriter` が Astro 生成インライン `<script>`（JSON-LD 以外）へ応答ごとの同じ nonce を付与する。初期HTML に版ID があれば同じ版を要求し、なければ現行版を取得する。ECharts はブラウザ側で描画する。

URLを共有可能な選択状態の正本とする。戻る・進む操作を反映し、条件変更時は古い取得を中止する。各要求の成否を分離し、healthの失敗で画面全体を消さない。Markdown、SEO、画面は共通の統計定義と書式を使う。

## 6. データ契約と公開単位

### 6.1 変換と検証

[県別登録](../municipalities/kanagawa/prefecture.json)の自治体IDを台帳に照合し、[登録処理](../scripts/municipalities.mjs)が自治体の配信設定を `municipalities/registered.json` に、県のホスト・表示設定・市町村一覧を `municipalities/prefectures.json` に統合する。生成物の差分はlintと両アプリのビルド前に検出する。県ホストは県slugと照合し、登録された市町村がある県のみに経路を設ける。台帳の変更でDNSや本番配信設定は変更されない。

[統合ジョブ](../pipelines/jobs/build_release.py)は地域IDに対応する県の `registry.py` から[取得処理](../pipelines/common/adapters.py)を解決する。取得対象は明示登録した地域と分野に限る。資料は自治体別台帳のほか、`shared/<資料群>` は県内共通、`national/<資料群>` は全国共通として指定できる。出力IDと原資料IDが異なる場合や歳入・歳出をまとめる場合は `source_groups` で対応付ける。

同一更新内で複数の取得処理に同じ `SourceBatch` を渡すと、URLごとに原本または取得失敗を一度だけ記録する。共通原本の保存には共通のキャッシュパスを指定する。更新をまたいで同じインスタンスを使わない。地域固有の処理は統計ファイルと出典情報を返し、[共通検証](../pipelines/validation/datasets.py)と分析用変換の成功後に統合ジョブがローカルの版情報を作る。横浜市の既存保存先は維持し、追加自治体では原本と出力のルート直下に地域IDを挟む。公開処理と定期更新の対象は引き続き横浜市だけとする。

原本のURL、SHA-256、サイズ、取得日時、確認できた原資料更新日を記録する。条件付き取得で304を受けた場合はURLとハッシュの一致する原本を再利用し、元の取得日時を保つ。キャッシュ対象は原本だけとする。

取得元固有の列名や日付形式はアダプターで正規化し、[分析SQL](../schemas/analytics.sql)の地域・観測モデルに変換する。Parquetはローカル分析用に分け、配信用JSONには年齢階級や財政科目の階層を保持する。観測の重複、期間短縮、行数減少、原資料消失、未確認の基準変更は自動公開を止めて調べる。

年齢別社会増減率は同じ暦年の1月1日の同年齢推計人口1,000人当たりで示す。年齢別人口JSON（1.1）の `migration_ages` に対応する `annual_series[].migration_population` を使う。月次推計と基準日・国勢調査基準・総数が一致しない場合は null とし、実数だけを利用する。年齢不詳は配分しない。合成区分は分子と分母をそれぞれ合計してから除算する。原資料が同一でもデータセットのスキーマ版変更を公開差分に含める。

年齢別人口移動は人口動態JSONの任意項目 `migration` で配信し、旧版ではタブを非表示にする。`ages` は自治体ごとの年齢下限・上限（最終区分の上限は null）で、各地域・暦年の `values` はその順に転入等・転出等・社会増減を並べる。横浜市の人口更新では2016年以降の年次第6〜8表を取得し、男女計・区合計・月次からの暦年計と照合する。市内移動とその他増減を含み、個人の定着率は算出できない。画面は最新10年を比較する。

横浜市では新規生成時は7件を必須とし、人口動態のない旧版6件も読み取れる。人口動態の収支と暦年集計は共通処理で検証する。行政区がない自治体は区間移動を対象外（null）とし、区比較を表示しない。財政の合計照合は現行の許容差1千円と確認済みの市債例外を維持する。他自治体には横浜市固有の例外を適用しない。必要系列と許容差は資料契約ごとに定める。

### 6.2 保存先

#### 自治体別の保存と将来の比較版

[ADR 0006](decisions/0006-municipality-publication.md)の構成を採用する。分野版は一つの分野の更新結果、自治体版（スナップショット）は利用者に同時に見せる分野版の組み合わせを指す。

| 保存先                                                           | 内容                                                                         |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| D1                                                               | カタログ、指標辞書、公開範囲別のポインタと切替管理。大容量の観測値は入れない |
| R2 `releases/{prefectureId}/{geographyId}/{domain}/{releaseId}/` | 不変の分野別JSONと出典・検証情報を持つmanifest                               |
| R2 `snapshots/{prefectureId}/{geographyId}/{snapshotId}/`        | 自治体の全公開分野を束ねるmanifestとファイル対応表                           |
| R2 `comparisons/{comparisonId}/`（計画）                         | 対象地域、参照した各自治体版、比較条件、除外理由、事前計算結果               |

公開済みのオブジェクトは不変として保持し、公開済みIDは再利用しない。

`prefectureId` は `geographyId` の先頭5文字から求める。例えば横浜市（`jp-141003`）の都道府県IDは `jp-14` となる。

| 共有D1の構成                                         | 検証する条件                                                                                                   |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `datasets`、`indicators`（自治体別の取得は後続段階） | 自治体が公開するデータセットだけを返す。指標の共通定義と自治体ごとの出典・適用条件を区別する                   |
| `domain_releases`、`domain_files`                    | 自治体・分野・分野版の所属を検証し、ファイルごとにパス、実際のR2キー、ハッシュを記録する                       |
| `snapshots`、`snapshot_releases`                     | 同じ自治体の分野版だけを結合する。一つの自治体版で各分野は最大1版とし、公開ポインタは自治体ごとに最大1件とする |

[D1スキーマ](../migrations/0005_municipal_snapshots.sql)では全自治体が同じ表を使う。例えば2自治体で同じ版IDと `population/monthly.json` を使っても、自治体IDを含む複合キーとR2の接頭辞で区別する。`snapshot_files` は自治体・自治体版・ファイルパスから分野版のオブジェクトを特定するビューである。自治体別の公開履歴を製本とする。

[ローカルの保存処理](../scripts/municipal-store.mjs)は分野版のファイルとmanifest、自治体版のmanifestを上書き禁止で保存し、読み戻して照合する。D1の一括処理で対応表と `snapshot_history` を同時に登録する。`current_snapshots` は各自治体の最大の更新番号を有効版として返す。復旧も新しい番号を追加する。同じ更新番号を使った競合は主キー制約で一括処理全体が失敗する。失敗時にR2に残るオブジェクトは対応表から参照できず、再試行には同じ内容が必要になる。

API v1の版IDに自治体版（スナップショットID）を対応させる。配信経路から確定した自治体、要求版、分野、ファイル名を照合し、公開済みの対応表からのみR2キーを取得する。所有者の異なる版は404とし、R2を読まない。キャッシュはホストと応答に影響する条件を区別する。

横浜市で共通経路を試すには、下記のローカル取り込み後に `npm run build` と `npm run test:snapshots` を実行する。プレビューでは `LOCAL_PREVIEW=1` で未公開時の画面を表示する。公開版があれば本番と同じ共通経路を使う。自治体版IDはURLに使い、JSON内部の分野版IDはmanifestの各項目と照合する。財政を再利用した場合など、この2つのIDは異なる。

### 6.3 横浜市の定期更新

[統計更新](../pipelines/jobs/update_data.py)は[自治体版](../pipelines/jobs/municipal_snapshot.py)を唯一の公開単位とする。`snapshot_history` にある版だけを配信する。

1. 自治体の現在のスナップショットIDを読み、対象分野の原資料URLと内容ハッシュを比較する。取得時刻や版IDだけの差なら終了する。
2. 分野別の作業領域で変換・検証し、新しい不変ファイルを保存する。R2から読み戻してサイズとハッシュを照合する。
3. 更新対象の新しい版と変更のない分野の既存版を束ねる。既存分野も許諾と内容を再検証し、必要系列が欠けていれば切り替えない。
4. 完成した自治体manifestを保存し、手順1で読んだ自治体版と更新番号を照合して次の番号でD1に一括登録する。競合時は最新の構成から再検証する。
5. 公開後にAPI、HTML、版別JSONの参照先を照合する。比較用バッチは検証済みの自治体版を固定し、比較版の完成後に別のポインタを切り替える。

例えば横浜市の人口だけを更新した場合、財政は直前の分野版を再利用する。全分野の取得でも差分が片方だけなら同様に扱う。閲覧中のページは最初に取得した自治体版のまま追加データを読む。比較版の更新に失敗しても自治体ページは更新でき、Portalには前回比較版の基準日と対象範囲が残る。

比較の判定は[提案書第5章](../PROPOSAL.md)に従う。共通の対象期間が存在しないときは比較を成立させず、理由を返す。比較用IDが同じでも定義や単位の照合を省略しない。

### 6.4 更新と復旧の検証

`npm test` は[テスト専用データ](../data/fixtures/storage.json)を使い、永続化しないローカルD1・R2で2自治体の更新、分野版の再利用、競合、破損、復旧を検証する。実データ用の[ローカルコマンド](../scripts/storage-local.mjs)は、現在登録済みの横浜市だけに対応する。`npm run setup:local` と[原資料の準備](../README.ja.md)が必要。

| コマンド                                                 | 新しいローカル管理表への操作                                                      |
| -------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `npm run storage:local -- apply`                         | 現行のローカル統計版を取り込む。初回は全分野を指定する                            |
| `npm run storage:local -- apply <新しい版ID> population` | 人口を更新し、財政は前回の分野版を再検証して使う。財政の更新には `finance` を指定 |
| `npm run storage:local -- check`                         | 有効版のファイル、対応表、manifestを原資料と照合する                              |
| `npm run storage:local -- restore <登録済みの版ID>`      | 指定版を再検証し、新しい更新番号で有効にする                                      |

各分野版の検証には元のローカル統計版と原資料キャッシュが必要。明示的な取り込みは既存の版IDを保持する。このローカルコマンドは定期更新を実行しない。通常のプレビューも同じ自治体版を使う。

[統計更新](../.github/workflows/update-data.yml)は現在、横浜市を対象とする。対象を広げる際は登録済みの自治体IDと分野から取得処理を選び、原本キャッシュ、作業領域、通知を分ける。まず既存の本番排他を維持し、同じ自治体を同時更新した場合も公開ポインタの条件付き更新で競合を検出する。

- 初回公開では公開ポインタが未登録の場合だけ作成する。更新の中断で未公開のファイルが残っても、公開経路からは参照させない。
- 復旧では前版の出典・利用条件・ファイルを再検証し、障害版が依然として公開中の場合だけ対象自治体のポインタを前版に戻す。別自治体と比較版のポインタは変更しない。
- ローカルでは同じファイル名を持つ2自治体で、他地域の版指定、キャッシュの交互参照、片方だけの更新失敗、競合、復旧を試す。変更対象外の版IDとファイルのハッシュが不変であることを確認する。

### 自治体共通のAPI v1

[配信処理](../apps/municipality/src/server/snapshot-store.ts)は自治体別の `current_snapshots`、`snapshot_history` と `snapshot_files` から対象版、初回有効化日時、配信可能なパスを取得する。未公開は404、公開済みの索引やファイルの不整合は503とする。

`snapshots/{prefectureId}/{geographyId}/{snapshotId}/publication.json` は単一の schema_version 2.0 マニフェストで、自治体版IDと各データセットの分野版ID、出典、ハッシュ、サイズ、更新履歴を記録する。D1で全体のダイジェストを照合し、ダウンロードは分野版の原バイト列をそのまま返す。GET・HEAD・条件付きGETで同一ETagを使う。

## 7. 外部契約と保護

| 公開経路                                                  | 変更時に確認する項目                                                                |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `/api/v1/health`、`/api/v1/catalog`、`/api/v1/indicators` | ステータス、キー、型、フィルター、自治体の分離                                      |
| `/api/v1/releases/current`                                | 自治体版とv2 manifestを返す。自治体版と分野版のID、パスと原バイト列のハッシュを照合 |
| `/data/v1/:release/:domain/:filename`                     | 県ホストの版別URLで本文、HEAD、ETag、条件付きGET、404を検証                         |
| `/llms.txt`、`/ai`、各 `index.md`                         | 既存リンク、本文、出典、版、Content-Typeを検証                                      |
| 画面・検索                                                | パス、クエリ、canonical、OGP、JSON-LD、サイトマップ、ファビコンを確認               |

入力は許可リストと形式で検証し、不正な値には400、未登録の資源には404を返す。公開済みの版と解決した地域の所属を確認し、検証済みmanifestの対応表からR2キーを解決する。古い版を現行版へ転送しない。

[セキュリティと利用量管理](security-cost.md)を参照。[現行の共通ヘッダー](../packages/ui/security.ts)も参照。公開GETだけを共有キャッシュの対象とし、ホスト、パス、版、応答を変えるクエリをキーに含める。HTML、health、エラー、個人別応答は共有しない。公開データのキャッシュミス時はD1・R2読取前に利用量を制限する。HTTPSのHTMLには応答ごとに新しいnonceを発行し、Astroが生成する実行用スクリプトも本番相当のCSPで検証する。script-srcにunsafe-inlineを追加しない。

## 8. CI・公開・復旧

[アプリ配信](../.github/workflows/deploy.yml)は承認済みSHAによる手動実行に限定する。[統計更新](../.github/workflows/update-data.yml)はGitHub ActionsでPythonとDuckDBを実行する。Cloudflare側にはスケジューラーを追加しない。[CI](../.github/workflows/ci.yml)は検証専用とする。

- 変更を加えたら、型、lint、format、単体、データ契約、両アプリのビルド、ローカルD1適用後のE2Eを実行する。共通部品の変更は両アプリで検証する。
- 公開する時は、D1とR2の整合性を確認してMunicipalityを配信し、公開URLを検査してからPortalを配信する。
- 障害が発生したら、アプリの不具合、統計更新の中断、公開済みデータの誤りを区別し、[復旧手順](deployment.md)を選ぶ。

構造化ログには処理名、地域ID、分野、版、失敗段階を残す。秘密情報や生のクエリは記録しない。更新遅延、エラー率、Worker CPU時間、D1・R2読取数、転送量を監視し、対象追加前後で比較する。失敗と鮮度警告は区別し、再試行には上限を設ける。

## 9. 品質の確認

画面、データ契約、公開処理を変更するときは、影響範囲に応じて以下を確認する。

| 観点     | 判定方法                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------ |
| 初期表示 | JavaScript無効時の見出し、数値、注記、出典、メタデータを照合。LCP、TTFB、転送JS量を比較                |
| 操作     | 地域変更、履歴移動、直リンク、表とグラフの同期、読込失敗からの再試行をPC・モバイルで確認               |
| 保守性   | HTMLの文字列置換を除去でき、本文・Markdown・SEOで同じ統計定義を共有できることをレビュー                |
| 配信     | 本番相当のCSPでReactとEChartsが動き、連続応答でnonceが変わり、キャッシュが自治体をまたがないことを確認 |
| 版管理   | 閲覧中の切替、同時更新、検証失敗、旧URL、ポインタ復旧を試験し、混在・消失・部分公開がないことを確認    |
| 運用     | SSRのCPU時間とストレージ読取回数から想定負荷での利用量を見積もり、予算内か判断                         |

統計の整合性、セキュリティ、アクセシビリティ、公開契約に回帰があれば公開を保留する。性能と費用は運用予算に照らして評価する。

参考資料　[AstroのIslands設計](https://docs.astro.build/en/concepts/islands/) · [Cloudflareアダプター](https://docs.astro.build/en/guides/integrations-guide/cloudflare/) · [依存バージョン](../package-lock.json)
