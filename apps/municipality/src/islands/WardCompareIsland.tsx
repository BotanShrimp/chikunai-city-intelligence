import { useMemo } from "react";
import { WardComparisonPage } from "../analysis/features/wards/WardComparisonPage";
import type { CityContext } from "../analysis/lib/municipality";
import { usePublicData } from "../analysis/lib/usePublicData";
import { IslandFallback, IslandFrame, IslandStatus } from "./IslandShell";

export interface WardCompareIslandProps {
  city: CityContext;
  version?: string;
  search?: string;
}

export function WardCompareIsland({ city, version, search = "" }: WardCompareIslandProps) {
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const { releaseData, wardMonthly, ageWard, loading, error, unavailable, changed, retry } =
    usePublicData("wards", city, version);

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
      {!loading && wardMonthly && ageWard && (
        <WardComparisonPage
          hasDynamics={releaseData?.manifest.datasets.some(
            (d) => d.dataset_id === city.series.dynamics && d.status === "published",
          )}
          wardMonthly={wardMonthly}
          ageWard={ageWard}
          initialCompare={params.get("compare")}
          initialMetric={params.get("metric")}
        />
      )}
    </IslandFrame>
  );
}
export default WardCompareIsland;
