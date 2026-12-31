import { sitePath, localPath } from "./base";
import { cityPaths, type AppRoute } from "@chikunai/domain/routes";
import type { CityContext } from "./municipality";
export type { AppRoute };

export function readLocation(city: CityContext) {
  const { search } = window.location;
  const pathname = localPath();
  const params = new URLSearchParams(search);
  const profile = [{ code: city.code, slug: city.slug }, ...city.wards].find(
    (region) => pathname === "/regions/" + region.slug + "/",
  );
  if (profile) params.set("ward", profile.code);
  return {
    route: profile
      ? "regions"
      : ((Object.keys(cityPaths) as AppRoute[]).find((route) => cityPaths[route] === pathname) ??
        "overview"),
    params,
  };
}

type Params = Record<string, string | number | null | undefined>;

export function buildPath(city: CityContext, route: AppRoute, params: Params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") search.set(key, String(value));
  }
  const profile =
    route === "regions"
      ? [{ code: city.code, slug: city.slug }, ...city.wards].find(
          (region) => region.code === search.get("ward"),
        )
      : undefined;
  if (profile) search.delete("ward");
  return (
    sitePath(
      profile?.code === city.code
        ? "/"
        : profile
          ? "/regions/" + profile.slug + "/"
          : cityPaths[route],
    ) + (search.size ? "?" + search.toString() : "")
  );
}

export function syncParams(city: CityContext, route: AppRoute, params: Params) {
  const next = buildPath(city, route, params);
  if (window.location.pathname + window.location.search !== next) {
    window.history.replaceState(null, "", next);
  }
}

export function navigate(path: string) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
