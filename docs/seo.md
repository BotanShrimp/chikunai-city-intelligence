# 検索・共有と機械可読な配信

## ページを追加するとき

[共通SEO](../packages/ui/seo.ts)は登録ホストとページ定義からcanonical、OGP、JSON-LD、robots.txt、サイトマップを生成する。自治体版では[公開機能と地域から組み立てた経路](../apps/municipality/src/server/snapshots.ts)をHTMLとMarkdownで共用する。PortalのサイトマップにはPortal自身のページだけを載せる。

[共通ページ定義](../apps/municipality/src/server/snapshots.ts)と[データセット定義](../packages/domain/datasets.ts)を確認する。Astroが初期HTMLに見出し、説明、正規URL、OGP、構造化データを出力する。本文、パンくず、サイトマップで同じ地域名とパスを使う。

- **地域のページ**　港北区のプロフィールは [`/regions/kohoku/`](https://kanagawa.chikunai.jp/yokohama/regions/kohoku/) のように固有のパスを持つ。
- **分析条件の共有**　[港北区の人口](https://kanagawa.chikunai.jp/yokohama/population/?ward=141097) はクエリで選択状態を復元する。canonicalは条件を除いた `/yokohama/population/` にする。引用時点を固定する場合は版別JSONも示す。
- **本文の再利用**　[人口のMarkdown](https://kanagawa.chikunai.jp/yokohama/population/index.md) とHTMLで統計版、定義、出典、利用条件を照合する。統計の取得失敗をゼロとして表示しない。

## 都道府県別URL

[ADR 0007](decisions/0007-prefecture-routing.md)に従い、正規経路のcanonical、OGP、JSON-LD、サイトマップ、Markdownの引用先とAI案内を `https://kanagawa.chikunai.jp/yokohama/` 配下に統一する。市全体のプロフィールはトップに含め、サイトマップは32件。県トップの登録一覧には `noindex` を指定する。画面内リンク、API取得とダウンロードは閲覧中の地域パスを維持する。[新旧URLの検証](../tests/release/prefecture.spec.ts)で確認する。

## 公開前後の確認

1. JavaScriptを無効にして初期本文と出典を確認する。ページソースでtitle、description、canonical、OGP、JSON-LDのURLと内容を照合する。
2. [robots.txt](https://kanagawa.chikunai.jp/robots.txt) から[サイトマップ](https://kanagawa.chikunai.jp/yokohama/sitemap.xml)をたどり、公開ページが正規ホストで開けることを確認する。
3. PCとスマートフォンで港北区の人口、[普通会計の歳出](https://kanagawa.chikunai.jp/yokohama/finance/?account=ordinary&year=2025&axis=nature)を開く。再読み込みと履歴移動後も選択条件、グラフ、代替表が一致することを確認する。
4. 旧ホストの転送はCloudflare Redirect Rulesで確認する。廃止したハッシュ形式は復元しない。`chikunai.jp` からwwwへの301でパスとクエリが保持されることを確認する。

ローカルでは[ブラウザテスト](../README.ja.md)、公開後は[本番運用の検査](deployment.md)を使う。
