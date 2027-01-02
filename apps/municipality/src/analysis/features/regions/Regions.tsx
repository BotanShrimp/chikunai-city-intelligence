import { PopulationNotes } from "../../components/PopulationNotes";
import { useCity } from "../../lib/cityContext";
import { AgeProfile } from "./AgeProfile";
import { sitePath } from "../../lib/base";
import { sourceDate } from "../../lib/sourceDate";
import { monthlyTiming } from "../../lib/populationBasis";
import CityExplorer from "../overview/CityExplorer";
import type { PopulationAgeWardPayload, PopulationWardMonthlyPayload } from "../../lib/api";
import { buildPath } from "../../lib/routing";

export default function Regions({
  data,
  age,
  params,
}: {
  data: PopulationWardMonthlyPayload;
  age: PopulationAgeWardPayload | null;
  params: URLSearchParams;
}) {
  const city = useCity();
  const places = data.latest_summary;
  const code = params.get("ward");
  const region = places.find((p) => p.geography_code === code);
  if (!region)
    return (
      <>
        <h1 id="main-heading" tabIndex={-1}>
          地域から探す
        </h1>
        <p>{city.name}全体または区を選ぶと、公開されている地域統計を確認できます。</p>
        {code && <p role="alert">指定の地域が見つかりません。下の一覧から選んでください。</p>}
        <div className="gateway">
          <a href={buildPath(city, "regions", { ward: city.code })}>
            <small>市全体</small>
            {city.name}のプロフィール →
          </a>
          {city.features.includes("regionComparison") && (
            <a href={sitePath("/regions/compare/")}>
              <small>複数の地域</small>
              {city.wards.length}区を比較する →
            </a>
          )}
        </div>
        {city.wards.length > 0 && (
          <section>
            <h2>区を選択</h2>
            <p className="hint">推計人口・{monthlyTiming(data)}</p>
            <PopulationNotes monthly={data} />
            <div className="places">
              {places
                .filter((p) => !p.is_city)
                .map((p) => (
                  <a
                    key={p.geography_code}
                    href={buildPath(city, "regions", { ward: p.geography_code })}
                  >
                    {p.geography_name}
                    <small>{p.population_total?.toLocaleString("ja-JP") ?? "欠測"} 人</small>
                  </a>
                ))}
            </div>
            <a className="source" href={data.source_url}>
              {data.source_name}・{data.license_id}（{sourceDate(data)}）
            </a>
          </section>
        )}
      </>
    );
  return (
    <>
      <div className="lineup">
        <h1 id="main-heading" tabIndex={-1}>
          {region.geography_name}
        </h1>
        {city.features.includes("regionComparison") && (
          <a
            className="action"
            href={buildPath(city, "wards", { compare: region.is_city ? null : code })}
          >
            他の区と比較 →
          </a>
        )}
      </div>
      <PopulationNotes monthly={data} age={age} />
      <CityExplorer data={data} params={params} route="regions" />
      {age && <AgeProfile age={age} code={region.geography_code} />}
    </>
  );
}
