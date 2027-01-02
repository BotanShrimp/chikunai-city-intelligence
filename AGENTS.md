# CHIKUNAI 開発規約

- コードを改修するときは、変更箇所の判断理由や統計上の前提など、処理だけでは読み取りにくい点に簡潔なコメントを添える。

- 応答は日本語。作業開始時にGitの状態、[提案書](PROPOSAL.md)、[設計書](docs/architecture.md)、該当ADRを確認する。
- Node 24、npm workspaces、Python 3.14、uvを使用する。両アプリはAstro、操作が必要な部分はReact。アプリ間で直接importせずpackagesに共有処理を置く。
- 地域台帳の正本は `schemas/geographies/<都道府県slug>.json`。変更後は `uv run --locked python -m pipelines.jobs.build_geographies` で `schemas/geographies.json` を再生成し、生成物を直接編集しない。ホスト完全一致と対象地域を検査し、未知の自治体を横浜市にフォールバックしない。Portalに統計ストレージの権限を付与しない。
- 県別のサイト登録は `municipalities/<県>/prefecture.json` と自治体設定を編集し、`npm run registry` で登録一覧を生成する。資料取得は `pipelines/sources/<県>/registry.py` に明示登録する。地域固有の処理から公開ポインタを変更しない。
- 統計の利用条件、定義、基準日、暫定区分、出典、版を保持する。架空値、欠損のゼロ変換、地域への按分、親子の合算、会計区分の混同、根拠のない財源フローは禁止。テスト用統計はdata/fixtures/に限定する。
- [検証手順](README.ja.md)に従う。CIは検証専用。JavaScriptアクションの更新時は公式action.ymlのruns.usingがnode24であることを確認する。機密情報、ローカル生成物、外部スキル本体をコミットしない。docs/private配下は.gitignoreだけ追跡する。
- GitHub公開、push、DNS、本番環境、課金や権限の変更には明示承認が必要。[運用手順](docs/deployment.md)に従い、アプリ配信と統計更新を分ける。
- 原資料と生成した統計版をGitに含めない。
