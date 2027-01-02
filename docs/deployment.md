# 本番運用

アプリの公開と統計データの更新は別々に実行する。統計だけを更新する場合、Workerの再配信は不要。実行結果はGitHub Actionsで対象のコミット、実行ID、各ジョブの結果を照合する。

| ワークフロー                                                             | 実行条件                                     | 変更対象                                                   |
| ------------------------------------------------------------------------ | -------------------------------------------- | ---------------------------------------------------------- |
| [Verify CHIKUNAI](../.github/workflows/ci.yml)                           | push、プルリクエスト、手動、公開前の呼び出し | 検証のみ                                                   |
| [Deploy CHIKUNAI](../.github/workflows/deploy.yml)                       | mainから手動実行                             | 自治体サイト（Municipality）、次にPortal                   |
| [Update municipal data](../.github/workflows/update-data.yml)            | 定期またはmainから手動実行                   | 都道府県単位の並列統計更新。差分確認のみも可能             |
| [Verify shared storage access](../.github/workflows/inspect-storage.yml) | mainから手動実行                             | 統計の読み取りとWorkerの接続設定を照合。書き込みは行わない |

## 本番環境と権限

GitHubの環境 `production` はブランチ `main` だけに限定する。アプリの配信ジョブは同時実行グループ `chikunai-production`、統計更新は都道府県単位の `chikunai-data-<prefecture>` を使う。操作前に実行中・待機中のジョブを確認する。

- 環境変数 `CLOUDFLARE_ACCOUNT_ID` と[配信先](../ops/targets.json)を照合する。開発用のD1設定を本番に適用しない。
- Secretsの `CLOUDFLARE_API_TOKEN` はWorker配信用、`CLOUDFLARE_DATA_API_TOKEN` はD1 REST API用。R2直接クライアント用には公開バケット限定の `R2_DATA_ACCESS_KEY_ID` / `R2_DATA_SECRET_ACCESS_KEY` と、非公開原本アーカイブバケット（`chikunai-ci-raw-archive`）限定の `R2_RAW_ACCESS_KEY_ID` / `R2_RAW_SECRET_ACCESS_KEY` を分けて設定する。原本R2を有効化する場合は Variables に `CHIKUNAI_RAW_BUCKET` と `R2_RAW_ENDPOINT` を設定する（未設定時は `actions/cache` にフォールバック）。値はログや作業記録に残さない。
- 配信前に両Workerの復旧可能なバージョンID、稼働中のコミット、統計版、最後の更新実行IDを控える。データ変更時にはD1の復旧時点、D1の公開履歴とR2の自治体版を照合し、復旧できる状態を確保する。

本番の読み書き先は、D1の `chikunai-ci-db` とR2の `chikunai-ci-data`。本番D1へのマイグレーションは、適用済みスキーマを確認した上で明示的に実行する。

## 統計ストレージの保全

公開版の正本は自治体別公開履歴（`snapshot_history`）。D1の公開履歴にある全版について、R2の自治体版 `publication.json`、分野版の `manifest.json`、対応する統計ファイルを保持する。過去版や他の分野から再利用されるファイルもあるため、現行版のIDや接頭辞だけで削除を判断しない。

保守時は統計更新を停止し、実行中の処理がないことを確認する。D1のエクスポートとR2の全キー、内容、ハッシュを非公開で保存し、復元したコピーで参照と整合性を確認する。作業後は公開API、版別ファイル、両サイトを検証して更新を再開する。

## アプリを公開する

1. [開発手順](../README.ja.md)に従い、必要な実データをローカルに用意する。プレビューを停止して `npm run build`、`npm run check:workers`、`npm run test:deployment` の順に実行すると、配信候補を本番に書き込まずに検証できる。
2. main先頭のCI成功を確認する。公開承認を受けたコミットの完全なSHAをproductionの変数 `CHIKUNAI_DEPLOY_SHA` に設定する。**Deploy CHIKUNAI → Run workflow** でmainを選び、`confirm` に同じSHAを入力する。
3. 検証ジョブと配信ジョブの両方を確認する。配信直前にmain先頭と統計版を照合し、D1の `snapshot_files` とR2の整合性を検査する。Municipalityの配信と検査が成功してからPortalを配信する。失敗やスキップを公開成功と扱わない。
4. 実行終了後は成否にかかわらず一時変数 `CHIKUNAI_DEPLOY_SHA` を解除する。配信は初回実行に限られる。再試行する場合は反映範囲を確認し、対象SHAを再照合して新しく手動実行する。

### 公開後の確認

[公開検査](../scripts/check-production.mjs)を再実行する場合、環境変数 `EXPECTED_RELEASE` に公開直前の統計版IDを設定し、`node scripts/check-production.mjs both` を実行する。両サイト、API、統計7件（旧版6件）のハッシュ、HTML、Markdown、応答ヘッダーを検査する。

[神奈川県](https://kanagawa.chikunai.jp/) の公開件数、横浜市の各ページ（西区など）、公開API、統計6ファイルのハッシュを県ホストで確認する。

PCとスマートフォンで[共有URLとグラフ](seo.md)を確認する。Workerのエラー率、応答時間、ストレージ読み取り数の変化は[利用量管理](security-cost.md)に従って確認する。

## 横浜市の統計を更新する

人口動態の初回追加では旧版6件を配信できるアプリを先にデプロイし、検査完了後に人口分野を更新する。初回は人口動態の新規掲載として記録する。配布元で月別CSVが同年の年間ZIPに置き換わる場合も、12か月の完全性と収録期間を検査する。

人口は毎週火曜07:23、財政は毎月1日10:41（日本時間）にGitHub Actionsで確認する。CloudflareのCron Triggerは使わない。

- 差分だけ確認する場合は、差分だけを確認する場合は、Update municipal dataで `main` を選び、`domain=all`、`publish` オフ、`restore` 空欄、`test_notification` オフで実行する。`full_download` をオンにすると、`actions/cache` からの復元を省略する。原本R2が設定されている場合は、引き続き原本R2を使用する。
- 統計を公開する場合は、承認後に `CHIKUNAI_DATA_WRITES=true` を設定する。手動で公開するときは `publish` をオンにし、定期公開を有効にするときは `DATA_AUTO_PUBLISH=true` も設定する。
- 実行後は `refresh` の結果と実行サマリーを確認する。失敗や鮮度警告があった場合は、`notify` の結果とGitHub Issuesを確認する。通常の成功時は通知がスキップされる。通知テストはIssueを作成する場合があるため、承認を受けてから実行する。

原資料のURLとSHA-256が同じなら現行版を維持する。期間短縮・行数減少・未確認の基準変更があれば公開を止め、[一次資料](governance/source-feasibility-report.md)を確認する。更新対象外の分野も再検証し、人口4件・財政3件を一緒に公開する。R2への保存と読み戻し、対応表の照合を経てD1の公開版を更新する。

定期公開だけを止めるには `DATA_AUTO_PUBLISH=false`、手動公開・復旧も止めるには `CHIKUNAI_DATA_WRITES=false` にする。取得自体を止めるにはワークフローを無効化する。進行中の処理の状態は別途確認する。

### 公開時の検証

変更のない分野は既存の版を再利用する。新しい分野版と自治体版をR2に保存し、読み戻してからD1の対応表と `snapshot_history` を単一バッチで登録する。自治体の直前の版と更新番号が変わっていれば公開を中止する。未参照オブジェクトは上書きしない。

## 障害から復旧する

後続の配信・更新を止め、実行ID、対象SHA、Workerと統計の版、最後に成功した処理を記録する。復旧操作は対象と影響を確認し、承認を受けて行う。

| 状況                 | 対応                                                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| アプリの回帰         | Municipalityだけ配信済みならそのWorkerだけを戻す。両方配信済みならPortal、Municipalityの順で記録済みの版に戻す。ドメインとバインディングを照合し、公開検査を行う。 |
| 統計更新が途中で停止 | 更新処理の停止を確認し、D1の履歴とR2を照合する。未登録なら新しい版IDで再実行する。登録済みなら再公開せず、公開検査を行う。                                         |
| 公開済み統計の誤り   | 手動更新の `restore` に `現在の版ID,復旧先の版ID` を指定し、公開と通知テストをオフにする。検証済みの過去版を次の更新番号で再度有効化する。履歴は削除しない。       |

ローカルで公開と復旧を検証するには、`data/marts/production/` に現行版と少なくとも一つの過去版を用意し、`npm run check:rollback` を実行する。[検証処理](../pipelines/jobs/check_rollback.py)はメモリ上で動き、本番の状態を変更しない。
