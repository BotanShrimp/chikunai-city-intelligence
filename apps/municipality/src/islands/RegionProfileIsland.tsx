import { useMemo } from "react";
import Regions from "../analysis/features/regions/Regions";
import type { CityContext } from "../analysis/lib/municipality";
import { usePublicData } from "../analysis/lib/usePublicData";
import { IslandFallback, IslandFrame, IslandStatus } from "./IslandShell";

export interface RegionProfileIslandProps {
  city: CityContext;
  version?: string;
  wardCode?: string;
}

export function RegionProfileIsland({ city, version, wardCode }: RegionProfileIslandProps) {
  const params = useMemo(() => {
    const search = new URLSearchParams();
    if (wardCode) search.set("ward", wardCode);
    return search;
  }, [wardCode]);
  const { wardMonthly, ageWard, loading, error, unavailable, changed, retry } = usePublicData(
    "regions",
    city,
    version,
  );

  return (
    <IslandFrame city={city}>
      <IslandStatus
        changed={changed}
        error={error}
        loading={loading}
        unavailable={unavailable}
        retry={retry}
      />
      {loading && <IslandFallback />}
      {!loading && wardMonthly && <Regions data={wardMonthly} age={ageWard} params={params} />}
    </IslandFrame>
  );
}
export default RegionProfileIsland;
