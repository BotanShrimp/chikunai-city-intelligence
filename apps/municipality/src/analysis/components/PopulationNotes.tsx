import type { PopulationAgeWardPayload, PopulationWardMonthlyPayload } from "../lib/api";
import { ageLabel, monthlyLabel } from "../lib/populationBasis";

export function PopulationTiming({ label }: { label: string }) {
  const [date, ...cadence] = label.split("・");
  return (
    <>
      <span className="inline-block">{date}</span>・<wbr />
      <span className="inline-block">{cadence.join("・")}</span>
    </>
  );
}

export function PopulationNotes({
  monthly,
  age,
}: {
  monthly?: PopulationWardMonthlyPayload | null;
  age?: PopulationAgeWardPayload | null;
}) {
  if (!monthly && !age) return null;
  return (
    <details className="rounded-lg border border-slate-200 bg-white px-4 text-sm text-slate-700">
      <summary className="cursor-pointer py-3 font-semibold text-[#14365d]">
        人口の推計方法と国勢調査の基準年
      </summary>
      <div className="space-y-2 pb-4 leading-relaxed">
        <p>
          基準日は、表示した人数がいつのものかを示します。国勢調査の基準年は、推計の出発点に使った調査の年です。
        </p>
        {monthly && (
          <p>
            <strong>月次の人口・世帯数（{monthlyLabel(monthly)}）</strong>
            <br />
            国勢調査の結果に出生・死亡・転入・転出などの届出を反映し、毎月1日現在の数値を推計します。
          </p>
        )}
        {age && (
          <p>
            <strong>年齢別人口・高齢化率（{ageLabel(age)}）</strong>
            <br />
            各年1月1日現在の年齢別人口を使います。
            {age.latest_is_provisional && "最新年は暫定値のため、今後改定されることがあります。"}
          </p>
        )}
        {monthly && age && (
          <p>
            月次と年齢別では、新しい国勢調査の結果を反映する時期が異なるため、同じ基準日でも人口が異なることがあります。
          </p>
        )}
        {monthly && (
          <ul className="list-disc ps-5">
            {monthly.limitations.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
