import { useMemo } from "react";
import { PopulationPage } from "../analysis/features/population/PopulationPage";
import type { CityContext } from "../analysis/lib/municipality";
import { usePublicData } from "../analysis/lib/usePublicData";
import { IslandFallback, IslandFrame, IslandStatus } from "./IslandShell";

export interface PopulationIslandProps {
  city: CityContext;
  version?: string;
  search?: string;
}

export function PopulationIsland({ city, version, search = "" }: PopulationIslandProps) {
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const {
    dynamics,
    cityAnnual,
    wardMonthly,
    ageWard,
    loading,
    error,
    unavailable,
    changed,
    retry,
  } = usePublicData("population", city, version);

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
      {!loading && cityAnnual && wardMonthly && ageWard && (
        <PopulationPage
          dynamics={dynamics}
          params={params}
          cityAnnual={cityAnnual}
          wardMonthly={wardMonthly}
          ageWard={ageWard}
          initialView={params.get("view")}
          initialWardCode={params.get("ward")}
        />
      )}
    </IslandFrame>
  );
}
export default PopulationIsland;
