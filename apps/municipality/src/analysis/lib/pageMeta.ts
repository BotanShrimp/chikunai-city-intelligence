import type { CityContext } from "./municipality";
import { cityPaths, type AppRoute } from "@chikunai/domain/routes";
import type { PageMeta } from "@chikunai/ui/seo";
const labels: Record<AppRoute, string> = {
  overview: "ホーム",
  regions: "地域から探す",
  wards: "行政区比較",
  themes: "テーマから探す",
  population: "人口・世帯",
  finance: "財政",
  methodology: "データライブラリ",
  about: "このサイトについて",
};
export function cityPage(city: CityContext, route: AppRoute, path: string): PageMeta {
  const ward = city.wards.find((r) => path === "/regions/" + r.slug + "/");
  const parent =
    ward || route === "wards"
      ? "regions"
      : route === "population" || route === "finance"
        ? "themes"
        : undefined;
  const crumbs = [{ name: labels.overview, path: "/" }];
  if (parent) crumbs.push({ name: labels[parent], path: cityPaths[parent] });
  if (route !== "overview") crumbs.push({ name: ward?.name ?? labels[route], path });
  return {
    origin: city.origin,
    path,
    crumbs,
    title:
      (ward
        ? city.name + ward.name + "の人口・世帯"
        : route === "overview"
          ? city.name + "の公開統計"
          : city.name + "｜" + labels[route]) + "｜CHIKUNAI",
    description: city.name + "の公開統計を出典とともに確認できます。",
    image: "portal",
    collection: ["regions", "themes", "methodology"].includes(route),
  };
}
