# ADR 0005　CHIKUNAIにAstroとReactを採用

**採用。**

PortalとMunicipalityのページ生成にAstroを使う。現在は両アプリとも `output: "server"` を設定している。固定記事の静的生成は将来の選択肢とする。初期本文、出典、検索用メタデータはAstroが担当する。地域選択、表、EChartsが連動する分析画面はReactで一つの状態を共有する。

本文とメタデータを一緒に生成することで、JavaScriptが実行されなくても概要や出典を読める。操作のないページには分析用のJavaScriptを送らず、グラフが必要な画面だけでReactを起動する。

横浜市の[分析画面の入口](../../apps/municipality/src/analysis/main.tsx)は React の `createRoot` で初期要約を対話画面に切り替える。データセット詳細は Astro で本文まで生成する。[設計書](../architecture.md)と[表示の確認方法](../seo.md)も参照。

分析画面ではAstroが検証済み自治体の地域コード・slug・公開系列を渡す。Reactはこのコンテキストを使ってデータ取得先と共有URLを生成する。共通URLの定義は [packages/domain/routes.ts](../../packages/domain/routes.ts) に置く。横浜市の詳細ページ・検索用情報は地域別の実装として維持する。
