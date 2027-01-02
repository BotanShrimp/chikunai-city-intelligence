import { useCity } from "../../lib/cityContext";
import { sitePath } from "../../lib/base";
import { syncParams } from "../../lib/routing";
import { useEffect, useMemo, useState } from "react";
import type { CurrentReleaseResponse, DatasetEntry, IndicatorEntry } from "../../lib/api";

interface MethodologyPageProps {
  params: URLSearchParams;
  datasets: DatasetEntry[];
  indicators: IndicatorEntry[];
  releaseData: CurrentReleaseResponse | null;
}

const DOMAIN_LABELS: Record<string, string> = {
  population: "人口・世帯",
  finance: "財政",
  economy: "経済",
  infrastructure: "インフラ",
  mobility: "モビリティ",
  environment: "環境",
};

export function MethodologyPage({
  params,
  datasets: catalog,
  indicators: dictionary,
  releaseData,
}: MethodologyPageProps) {
  const city = useCity();
  const GEO_LABELS: Record<string, string> = {
    city: city.name + "全域",
    ward: city.wards.length + "行政区",
    town: "町丁",
    mesh: "メッシュ",
    point: "地点",
  };

  const [query, setQuery] = useState(params.get("q") ?? "");
  const domainParam = params.get("domain");
  const [domain, setDomain] = useState(
    domainParam === "population" || domainParam === "finance" ? domainParam : "",
  );
  const matches = (category: string, text: string) =>
    (!domain || domain === category) && text.toLowerCase().includes(query.trim().toLowerCase());
  const datasets = catalog.filter((d) =>
    matches(d.domain, [d.label, d.dataset_id, d.license_id].join(" ")),
  );
  const published = datasets;
  const indicators = dictionary.filter((d) =>
    matches(d.domain, [d.display_name_ja, d.definition_ja, d.indicator_id].join(" ")),
  );
  const section = params.get("tab");
  const [tab, setTab] = useState(
    section && ["dictionary", "release", "ai"].includes(section) ? section : "catalog",
  );
  useEffect(() => {
    const search = tab === "catalog" || tab === "dictionary";
    syncParams(city, "methodology", {
      tab,
      q: search ? query : null,
      domain: search ? domain : null,
    });
  }, [tab, query, domain]);
  const [aiQuestion, setAiQuestion] = useState(`${city.name}の公開統計から分かる変化を整理して。`);
  const [copyStatus, setCopyStatus] = useState("");

  const llmsUrl = `${city.origin}/llms.txt`;

  const generatedPrompt = useMemo(() => {
    const cleanQ = aiQuestion.replace(/\s*[\r\n]+\s*/g, " ").trim();
    return [
      `${llmsUrl} を読んで、CHIKUNAI の公開データで調べてください。`,
      `知りたいこと：${cleanQ || city.name + "の公開統計を整理して。"}`,
      "出典URL・対象期間・単位・暫定値フラグ・データから分かること／分からないことを分けて回答してください。",
    ].join("\n");
  }, [aiQuestion, llmsUrl, city.name]);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setCopyStatus("AI への依頼文をクリップボードにコピーしました。");
    } catch {
      setCopyStatus("コピーに失敗しました。テキストを選択してコピーしてください。");
    }
  };

  return (
    <div className="space-y-8">
      <h1 id="main-heading" tabIndex={-1}>
        データライブラリ
      </h1>
      <p>統計の出典と利用条件、指標の計算方法、公開データの更新情報を確認できます。</p>
      <div className="switches">
        {Object.entries({
          catalog: "データ・出典",
          dictionary: "指標辞書",
          release: "更新情報",
          ai: "AI・開発者向け",
        }).map(([id, label]) => (
          <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "catalog" && published.length > 0 && (
        <section aria-label="公開データセット">
          <h2>公開データセット</h2>
          <p>収録期間、出典と利用条件を確認し、公開版の JSON を取得できます。</p>
          <div className="gateway">
            {published.map((d) => (
              <a key={d.path} href={sitePath(d.detailPath)}>
                <small>{DOMAIN_LABELS[d.domain]}</small>
                {d.label} →
              </a>
            ))}
          </div>
        </section>
      )}
      {tab === "dictionary" && (
        <p className="hint">
          人口は同じ基準日でも、国勢調査の基準年や改定時期によって異なります。
          直近の人数は月別推移、長期の変化は年次統計、年齢割合は年齢別統計で確認してください。
          <a className="action" href={sitePath("/population/")}>
            人口と世帯で基準を確認 →
          </a>
        </p>
      )}
      {(tab === "catalog" || tab === "dictionary") && (
        <>
          <div className="lineup">
            <input
              type="search"
              aria-label="統計を検索"
              placeholder="人口、市債、会計などを検索"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="テーマを絞り込む"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
            >
              <option value="">全テーマ</option>
              {city.features.includes("population") && (
                <option value="population">人口・世帯</option>
              )}
              {city.features.includes("finance") && <option value="finance">財政</option>}
            </select>
          </div>
          {!(tab === "catalog" ? datasets.length : indicators.length) && (
            <p role="status">該当する項目がありません。検索語やテーマを変更してください。</p>
          )}
        </>
      )}
      {tab === "ai" && (
        <section className="space-y-3" aria-labelledby="ai-guide-heading">
          <h2 id="ai-guide-heading" className="text-lg font-bold text-[#14365d]">
            自分の AI で分析する（LLM ガイド）
          </h2>
          <div className="rounded-lg border border-slate-300 bg-white p-4 space-y-4 text-sm">
            <p className="text-xs sm:text-sm text-slate-700">
              サイト側で有料のチャット AI や認証なし MCP サーバーを持たず、ふだんお使いの ChatGPT /
              Claude / Gemini などに
              <strong> /llms.txt </strong>
              と公開 JSON を直接読ませて分析する軽量な構成（第1段階）を提供しています。
            </p>

            <p>
              Markdown で読む{" "}
              <a className="underline" href={sitePath("/data/index.md")}>
                データ一覧と地域別リンク
              </a>{" "}
              {city.features.includes("population") && (
                <>
                  {" "}
                  ・{" "}
                  <a className="underline" href={sitePath("/population/index.md")}>
                    人口・世帯
                  </a>
                </>
              )}
              {city.features.includes("finance") && (
                <>
                  {" "}
                  ・{" "}
                  <a className="underline" href={sitePath("/finance/index.md")}>
                    財政
                  </a>
                </>
              )}
            </p>
            <div className="space-y-2">
              <label
                htmlFor="ai-question-input"
                className="block text-xs font-semibold text-slate-700"
              >
                AI に調べてもらいたい質問
              </label>
              <input
                id="ai-question-input"
                type="text"
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900"
              />
            </div>

            <div className="space-y-2">
              <pre className="whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 font-mono">
                {generatedPrompt}
              </pre>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  className="rounded-md bg-[#14365d] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0e2642] cursor-pointer"
                >
                  依頼文をコピー
                </button>
                <a
                  href={sitePath("/llms.txt")}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-[#14365d] underline hover:text-blue-800"
                >
                  /llms.txt を開く
                </a>
              </div>
              <div role="status" className="text-xs text-slate-600 min-h-4">
                {copyStatus}
              </div>
            </div>
          </div>
        </section>
      )}
      {tab === "release" && releaseData && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-[#14365d]">最新の公開データとファイルの検証情報</h2>
          <div className="rounded-lg border border-slate-300 bg-white p-4 space-y-3 text-sm">
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <dt className="text-xs text-slate-500">Release ID</dt>
                <dd className="font-mono font-bold text-slate-900">
                  {releaseData.release.release_id}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">生成日時 (UTC)</dt>
                <dd className="font-mono text-xs text-slate-800">
                  {releaseData.manifest.generated_at}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">種別</dt>
                <dd className="text-slate-800">
                  {releaseData.manifest.is_fixture ? "PoC（フィクスチャ）" : "実データ公開リリース"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">収録データセット数</dt>
                <dd className="font-semibold text-slate-900">
                  {releaseData.manifest.datasets.length} 件
                </dd>
              </div>
            </dl>
            <div role="region" tabIndex={0} aria-label="公開ファイル" className="overflow-auto">
              <table className="w-full text-xs border-collapse">
                <caption className="sr-only">公開ファイルの対象期間と検証情報</caption>
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-50">
                    <th scope="col" className="p-2 text-start">
                      dataset_id
                    </th>
                    <th scope="col" className="p-2 text-start">
                      データ版
                    </th>
                    <th scope="col" className="p-2 text-start">
                      期間
                    </th>
                    <th scope="col" className="p-2 text-end">
                      行数
                    </th>
                    <th scope="col" className="p-2 text-start">
                      SHA-256（先頭16桁）
                    </th>
                    <th scope="col" className="p-2 text-end">
                      上流ファイル数
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {releaseData.manifest.datasets.map((ds) => (
                    <tr key={ds.dataset_id} className="border-b border-slate-200">
                      <th scope="row" className="p-2 text-start font-mono">
                        {ds.dataset_id}
                      </th>
                      <td className="p-2 font-mono">{ds.release_id}</td>
                      <td className="p-2 font-mono">{ds.period}</td>
                      <td className="p-2 text-end tabular-nums">
                        {ds.row_count?.toLocaleString("ja-JP") ?? "—"}
                      </td>
                      <td className="p-2 font-mono text-slate-600">
                        {ds.sha256 ? ds.sha256.slice(0, 16) : "—"}
                      </td>
                      <td className="p-2 text-end tabular-nums text-slate-600">
                        {ds.source_files ? `${ds.source_files.length} 件` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <h2 className="text-lg font-bold text-[#14365d]">公開履歴</h2>
          {releaseData.manifest.history?.length ? (
            <ol className="space-y-2 text-sm">
              {releaseData.manifest.history.map((entry) => (
                <li
                  key={entry.release_id}
                  className="rounded-lg border border-slate-300 bg-white p-4"
                >
                  <details>
                    <summary className="cursor-pointer font-semibold">
                      <time dateTime={entry.generated_at}>{entry.generated_at.slice(0, 10)}</time>
                      {" 生成（UTC） · "}
                      {entry.changes.length} 件の変更
                    </summary>
                    <p className="my-2 break-all font-mono text-xs">
                      {entry.previous} → {entry.release_id}
                    </p>
                    {entry.changes.length === 0 && (
                      <p>原資料・対象期間・行数に変更はありません。</p>
                    )}
                    <ul className="space-y-2">
                      {entry.changes.map((change) => (
                        <li key={change.path}>
                          <strong>
                            {catalog.find((d) => d.path === change.path)?.label ?? change.path}
                          </strong>
                          <p>
                            {change.before == null
                              ? "新規掲載 " + change.after
                              : change.before === change.after
                                ? change.after
                                : `${change.before} → ${change.after}`}
                          </p>
                          <p>
                            原資料の変更 {change.files_changed} 件 · 行数の増減{" "}
                            {change.row_delta > 0 ? "+" : ""}
                            {change.row_delta} 行
                          </p>
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-slate-600">記録された変更履歴はまだありません。</p>
          )}
        </section>
      )}
      {tab === "catalog" && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-[#14365d]">
            統計の出典とライセンス（{datasets.length}件）
          </h2>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="methodology-catalog-caption"
            className="table-wrapper"
          >
            <table className="catalog-table">
              <caption id="methodology-catalog-caption">
                一次ソース・ライセンス検証済みデータセット一覧
              </caption>
              <thead>
                <tr>
                  <th scope="col">データセット名</th>
                  <th scope="col">領域</th>
                  <th scope="col">対象期間</th>
                  <th scope="col">粒度</th>
                  <th scope="col">ライセンス / 形式</th>
                </tr>
              </thead>
              <tbody>
                {datasets.map((ds) => (
                  <tr key={ds.dataset_id}>
                    <th scope="row">
                      <a
                        href={
                          ds.source_url?.startsWith("https://")
                            ? ds.source_url
                            : sitePath(ds.detailPath)
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#14365d] underline hover:text-blue-800"
                      >
                        {ds.label}
                      </a>
                      <div className="font-normal text-xs text-slate-600 mt-1 font-mono">
                        {ds.dataset_id}
                      </div>
                    </th>
                    <td>{DOMAIN_LABELS[ds.domain] ?? ds.domain}</td>
                    <td className="font-mono text-xs">{ds.period}</td>
                    <td>{(ds.geography_level ?? []).map((g) => GEO_LABELS[g] ?? g).join(" / ")}</td>
                    <td>
                      <a
                        href={
                          ds.license_id === "CC-BY-4.0"
                            ? "https://creativecommons.org/licenses/by/4.0/"
                            : sitePath(ds.detailPath)
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-slate-800"
                      >
                        {ds.license_id}
                      </a>
                      <span className="text-slate-500 text-xs ms-1">({ds.format})</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {tab === "dictionary" && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-[#14365d]">
            指標の定義と計算方法（{indicators.length}件）
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {indicators.map((ind) => (
              <article
                key={ind.indicator_id}
                className="rounded-lg border border-slate-300 bg-white p-4 space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#14365d]">{ind.display_name_ja}</h3>
                  <span className="shrink-0 rounded bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                    {ind.unit}
                  </span>
                </div>
                <p className="text-slate-700">{ind.definition_ja}</p>
                <dl className="space-y-1 text-slate-600 pt-1 border-t border-slate-100">
                  <div>
                    <dt className="inline font-semibold text-slate-700">算出方法: </dt>
                    <dd className="inline">{ind.calculation_method_ja}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-700">制約・注意: </dt>
                    <dd className="inline">{ind.limitations_ja}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-700">粒度 / 時間軸: </dt>
                    <dd className="inline font-mono">
                      {ind.geography_grain} / {ind.time_grain}
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
