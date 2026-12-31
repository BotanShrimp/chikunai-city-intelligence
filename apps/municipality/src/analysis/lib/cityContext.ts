import { createContext, useContext } from "react";
import type { CityContext } from "./municipality";

export const CityProvider = createContext<CityContext | null>(null);
export function useCity() {
  const city = useContext(CityProvider);
  if (!city) throw Error("Missing municipality context");
  return city;
}
