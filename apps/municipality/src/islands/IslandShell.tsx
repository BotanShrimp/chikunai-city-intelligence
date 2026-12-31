import type { ReactNode } from "react";
import { CityProvider } from "../analysis/lib/cityContext";
import type { CityContext } from "../analysis/lib/municipality";

export function IslandFallback() {
  return (
    <div role="status" className="min-h-64 space-y-4">
      <span className="sr-only">統計データを読み込んでいます</span>
      <div aria-hidden="true" className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 rounded-lg bg-slate-100" />
        ))}
      </div>
      <div aria-hidden="true" className="h-80 rounded-lg bg-slate-100" />
    </div>
  );
}

export function IslandStatus({
  changed,
  error,
  loading,
  unavailable,
  retry,
}: {
  changed: boolean;
  error: boolean;
  loading: boolean;
  unavailable?: boolean;
  retry: () => void;
}) {
  return (
    <>
      {changed && (
        <p
          role="alert"
          className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm"
        >
          公開版が更新されました。
          <a
            href={typeof window !== "undefined" ? window.location.href : ""}
            className="underline ms-2"
          >
            最新の統計を読み直す
          </a>
        </p>
      )}
      {error && !loading && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <p>一部の統計データを取得できませんでした。時間をおいてもう一度お試しください。</p>
          <button type="button" className="action mt-2" onClick={retry}>
            再読み込み
          </button>
        </div>
      )}
      {unavailable && <p role="status">このテーマの統計は公開準備中です。</p>}
    </>
  );
}

export function IslandFrame({ city, children }: { city: CityContext; children: ReactNode }) {
  return <CityProvider.Provider value={city}>{children}</CityProvider.Provider>;
}
