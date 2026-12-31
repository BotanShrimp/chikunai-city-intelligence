import { useMemo } from "react";
import { FinancePage } from "../analysis/features/finance/FinancePage";
import type { CityContext } from "../analysis/lib/municipality";
import { usePublicData } from "../analysis/lib/usePublicData";
import { IslandFallback, IslandFrame, IslandStatus } from "./IslandShell";

export interface FinanceIslandProps {
  city: CityContext;
  version?: string;
  search?: string;
}

export function FinanceIsland({ city, version, search = "" }: FinanceIslandProps) {
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const { finOrdinary, finGeneral, finDebt, loading, error, unavailable, changed, retry } =
    usePublicData("finance", city, version);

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
      {!loading && finOrdinary && finGeneral && finDebt && (
        <FinancePage
          ordinary={finOrdinary}
          general={finGeneral}
          debt={finDebt}
          initialAccount={params.get("account")}
          initialYear={params.get("year")}
          initialAxis={params.get("axis")}
        />
      )}
    </IslandFrame>
  );
}
export default FinanceIsland;
