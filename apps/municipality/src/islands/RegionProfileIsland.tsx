import { useMemo } from "react";
import Regions from "../analysis/features/regions/Regions";
import type { CityContext } from "../analysis/lib/municipality";
import { usePublicData } from "../analysis/lib/usePublicData";
import { IslandFallback, IslandFrame, IslandStatus } from "./IslandShell";

export interface RegionProfileIslandProps {
  city: CityContext;
  version?: string;
  wardCode?: string;
  search?: string;
}

export function RegionProfileIsland({
  city,
  version,
  wardCode,
  search = "",
}: RegionProfileIslandProps) {
  const params = useMemo(() => {
    const params = new URLSearchParams(search);
    if (wardCode) params.set("ward", wardCode);
    return params;
  }, [search, wardCode]);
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
