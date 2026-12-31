import type { CityContext } from "../../lib/municipality";
import { basePath } from "../../lib/base";
export default function About({
  city,
  prefix = basePath(),
}: {
  city: CityContext;
  prefix?: string;
}) {
  return (
    <>
      <h1 id="main-heading" tabIndex={-1}>
        このサイトについて
      </h1>
      <section className="reading">
        <h2>{city.shortName}を、数字から身近に。</h2>
        <p>
          {city.brand} は市民が{city.shortName}
          の変化を調べ、根拠を確かめられるようにする独立したプロジェクトです。{city.name}
          の公式サービスではありません。
        </p>
      </section>
      <section>
        <h2>集計と比較の方針</h2>
        <p>
          {city.name}
          の公開資料から集計し、期間・単位・地域・会計を確認します。欠測はゼロに置き換えず、市の財政額を区に割り振りません。統計から因果関係や地域の優劣は判断できません。
        </p>
      </section>
      <section>
        <h2>再利用と注意事項</h2>
        <p>
          独自のコード・スキーマ・文書は Apache License
          2.0。統計には出典ごとの利用条件が適用されます。更新や遡及改定で数値が変わるため、利用の際には原資料もご確認ください。
        </p>
        <a className="action" href={prefix + "/data/"}>
          出典とライセンスを確認 →
        </a>
      </section>
    </>
  );
}
