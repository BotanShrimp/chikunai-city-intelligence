import { useMemo } from "react";
import { MethodologyPage } from "../analysis/features/methodology/MethodologyPage";
import type { CityContext } from "../analysis/lib/municipality";
import { usePublicData } from "../analysis/lib/usePublicData";
import { IslandFallback, IslandFrame, IslandStatus } from "./IslandShell";

export interface DataLibraryIslandProps {
  city: CityContext;
  version?: string;
  search?: string;
}

export function DataLibraryIsland({ city, version, search = "" }: DataLibraryIslandProps) {
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const { datasets, indicators, releaseData, loading, error, changed, retry } = usePublicData(
    "methodology",
    city,
    version,
  );

  return (
    <IslandFrame city={city}>
      <IslandStatus changed={changed} error={error} loading={loading} retry={retry} />
      {loading && <IslandFallback />}
      {!loading && (
        <MethodologyPage
          params={params}
          datasets={datasets ?? []}
          indicators={indicators ?? []}
          releaseData={releaseData}
        />
      )}
    </IslandFrame>
  );
}
export default DataLibraryIsland;
