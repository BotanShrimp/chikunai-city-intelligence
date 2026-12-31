import type { CityContext } from "../../lib/municipality";
import { basePath } from "../../lib/base";
const topics = [
  ["population", "人口・世帯（Population）"],
  ["finance", "財政（Finance）"],
  ["economy", "経済（Economy）"],
  ["infrastructure", "インフラ（Infrastructure）"],
  ["mobility", "交通（Mobility）"],
  ["environment", "環境（Environment）"],
];
export default function Themes({
  city,
  prefix = basePath(),
}: {
  city: CityContext;
  prefix?: string;
}) {
  return (
    <>
      <h1 id="main-heading" tabIndex={-1}>
        テーマから探す
      </h1>
      <p>公開データと出典をテーマ別に確認できます。</p>
      <div className="gateway">
        {topics.map(([id, name]) =>
          city.features.includes(id) ? (
            <a key={id} href={prefix + "/" + id + "/"}>
              <small>公開中</small>
              {name} →
            </a>
          ) : (
            <article key={id}>
              <small>未公開</small>
              {name}
            </article>
          ),
        )}
      </div>
    </>
  );
}
