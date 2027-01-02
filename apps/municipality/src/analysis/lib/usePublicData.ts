import { seriesPath, type CityContext } from "./municipality";
import { useEffect, useState } from "react";
import type { AppRoute } from "./routing";
import {
  fetchDynamics,
  fetchCatalog,
  fetchCurrentRelease,
  fetchFinanceGeneralAccount,
  fetchFinanceMunicipalDebt,
  fetchFinanceOrdinaryAccount,
  fetchHealth,
  fetchIndicators,
  fetchPopulationAgeWard,
  fetchPopulationCityAnnual,
  fetchPopulationWardMonthly,
} from "./api";

type Loader<T> = (id: string, signal: AbortSignal) => Promise<T>;
type Result<T> = { key: string; value?: T; failedAttempt?: number };

// Each mounted resource owns a single request. Defer starting until React's
// StrictMode setup/cleanup cycle finishes. Keep successes when switching views.
function useResource<T>(key: string | null, load: Loader<T>, attempt: number) {
  const [result, setResult] = useState<Result<T>>();
  const ready = result?.key === key && result.value !== undefined;
  useEffect(() => {
    if (!key || ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    queueMicrotask(async () => {
      if (signal.aborted) return;
      try {
        const value = await load(key, signal);
        if (!signal.aborted) setResult({ key, value });
      } catch {
        if (!signal.aborted) setResult({ key, failedAttempt: attempt });
      }
    });
    return () => controller.abort();
  }, [key, load, ready, attempt]);
  const failed = !!key && result?.key === key && result.failedAttempt === attempt;
  return {
    value: ready ? result.value : undefined,
    failed,
    pending: !!key && !ready && !failed,
  };
}

const release = (id: string, signal: AbortSignal) => fetchCurrentRelease(signal, id);
const health = (_: string, signal: AbortSignal) => fetchHealth(signal);
const catalog = (id: string, signal: AbortSignal) => fetchCatalog(undefined, signal, id);
const indicators = (id: string, signal: AbortSignal) => fetchIndicators(undefined, signal, id);

export function usePublicData(route: AppRoute, city: CityContext, pinnedVersion?: string) {
  const [attempt, setAttempt] = useState(0);
  const home = route === "overview";
  const library = route === "methodology";
  const needsData = route !== "themes" && route !== "about";
  const pinned =
    pinnedVersion ??
    (typeof document !== "undefined"
      ? (document.getElementById("city-shell")?.dataset.version ??
        document.getElementById("root")?.dataset.version)
      : undefined);
  const current = useResource(needsData ? pinned || "current" : null, release, attempt);
  const received = current.value?.release.release_id;
  const changed = !!(received && pinned && received !== pinned);
  const id = changed ? null : (received ?? null);
  const entries = current.value?.manifest.datasets ?? [];
  const published = (domain: string) =>
    entries.some((d) => d.domain === domain && d.status === "published");
  const population = home || route === "population" || route === "regions" || route === "wards";
  const finance = home || route === "finance";
  const popId = population && published("population") ? id : null;
  const finId = finance && published("finance") ? id : null;
  const probe = useResource(home ? "health" : null, health, attempt);
  const datasets = useResource(library || home ? id : null, catalog, attempt);
  const dictionary = useResource(library ? id : null, indicators, attempt);
  const file = (role: string, version: string | null) => seriesPath(city, entries, version, role);
  const annual = useResource(
    route === "population" ? file("annual", popId) : null,
    fetchPopulationCityAnnual,
    attempt,
  );
  const dynamics = useResource(
    route === "population" ? file("dynamics", popId) : null,
    fetchDynamics,
    attempt,
  );
  const monthly = useResource(file("monthly", popId), fetchPopulationWardMonthly, attempt);
  const age = useResource(file("age", popId), fetchPopulationAgeWard, attempt);
  const ordinary = useResource(file("ordinary", finId), fetchFinanceOrdinaryAccount, attempt);
  const general = useResource(
    route === "finance" ? file("general", finId) : null,
    fetchFinanceGeneralAccount,
    attempt,
  );
  const debt = useResource(file("debt", finId), fetchFinanceMunicipalDebt, attempt);
  const resources = [
    current,
    datasets,
    dictionary,
    annual,
    dynamics,
    monthly,
    age,
    ordinary,
    general,
    debt,
  ];
  return {
    health: probe.value,
    releaseData: changed ? null : (current.value ?? null),
    datasets: datasets.value?.datasets,
    indicators: dictionary.value?.indicators,
    dynamics: dynamics.value,
    cityAnnual: annual.value,
    wardMonthly: monthly.value ?? null,
    ageWard: age.value ?? null,
    finOrdinary: ordinary.value ?? null,
    finGeneral: general.value,
    finDebt: debt.value,
    loading: resources.some((r) => r.pending),
    changed,
    error: resources.some((r) => r.failed),
    unavailable: !!(id && !home && ((population && !popId) || (finance && !finId))),
    retry: () => setAttempt((n) => n + 1),
  };
}
