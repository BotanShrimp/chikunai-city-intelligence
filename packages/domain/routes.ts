export const cityPaths = {
  overview: "/",
  regions: "/regions/",
  wards: "/regions/compare/",
  themes: "/themes/",
  population: "/population/",
  finance: "/finance/",
  methodology: "/data/",
  about: "/about/",
} as const;

export type AppRoute = keyof typeof cityPaths;
