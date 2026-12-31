import { useCity } from "../../lib/cityContext";
import type { PopulationAgeWardPayload } from "../../lib/api";
import { sourceDate } from "../../lib/sourceDate";
import { buildPath } from "../../lib/routing";
export function AgeProfile({ age, code }: { age: PopulationAgeWardPayload; code: string }) {
  const city = useCity();
  const stats = age.annual_series.find(
    (r) => r.geography_code === code && r.reference_date === age.latest_date,
  );
  return (
    <section className="reading">
      <h2>年齢構成と高齢化率</h2>
      <p>
        {age.latest_date} 現在（{age.latest_census_base_year}年国勢調査基準
        {age.latest_is_provisional ? "・暫定値" : ""}）
      </p>
      <p>
        高齢化率は {stats?.aging_rate_pct?.toFixed(2) ?? "欠測"} %。65歳以上の人口を、年齢不詳（
        {stats?.unknown_age?.toLocaleString("ja-JP") ?? "欠測"} 人）を除いた人口で割った割合です。
      </p>
      <a className="source" href={age.source_url}>
        {age.source_name}・{age.license_id}（{sourceDate(age)}）
      </a>
      <a className="action" href={buildPath(city, "population", { ward: code, view: "age" })}>
        年齢構成の推移を見る →
      </a>
    </section>
  );
}
