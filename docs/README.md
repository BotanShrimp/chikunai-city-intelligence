# CHIKUNAI ドキュメント

CHIKUNAIは自治体の公開統計を調べられる非公式のオープンソースプロジェクトです。[Portal](https://www.chikunai.jp/) から、最初の対応自治体である [横浜市](https://kanagawa.chikunai.jp/yokohama/) の人口・世帯と財政を調べられます。

| 目的                                               | 読む文書                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------- |
| 手元で起動してテストする                           | [日本語の開発手順](../README.ja.md) · [English README](../README.md)  |
| 公開範囲と神奈川県内への展開計画を知る             | [開発提案書](../PROPOSAL.md)                                          |
| サイトの構成と統計の流れを追う                     | [アーキテクチャ設計書](architecture.md)                               |
| 出典や統計の定義を確認する                         | [横浜市の一次資料と統計定義](governance/source-feasibility-report.md) |
| アプリを公開する、統計を更新する、障害から復旧する | [本番運用](deployment.md)                                             |
| 読み取り制限や費用を調べる                         | [セキュリティと利用量管理](security-cost.md)                          |
| ページや共有URLを追加する                          | [検索・共有と機械可読な配信](seo.md)                                  |

## 設計判断の記録（ADR）

現在の構成は[アーキテクチャ設計書](architecture.md) が正本です。ADR は各設計判断のの背景や経緯を確認したい時に参照してください。

1. [アーキテクチャ・ライセンス・データソース](decisions/0001-mvp-architecture-and-data-sources.md)
2. [地域とテーマの二つの入口](decisions/0002-information-architecture.md)
3. [Workerの配信単位とURL](decisions/0003-chikunai-workers.md)
4. [地域と統計の共通モデル](decisions/0004-shared-geography.md)
5. [AstroとReactの役割](decisions/0005-astro-react.md)
6. [共有ストレージと自治体ごとの統計公開](decisions/0006-municipality-publication.md)
7. [都道府県ホストと地域パス](decisions/0007-prefecture-routing.md)
8. [全国の地域階層](decisions/0008-geography-hierarchy.md)
9. [都道府県別の開発分担と資料取得](decisions/0009-regional-development.md)
10. [Astro Islands 化と非公開 R2 原本アーカイブ](decisions/0010-astro-islands-and-raw-archive.md)

`docs/private/` はローカルの作業資料用です。Gitで追跡するのは `.gitignore` だけです。
