import type { PopulationAgeWardPayload, PopulationWardMonthlyPayload } from "./api";

export function monthlyBasis(data: PopulationWardMonthlyPayload) {
  return data.census_basis ?? null;
}

export function monthlyLabel(data: PopulationWardMonthlyPayload) {
  const basis = monthlyBasis(data);
  return basis ? `${basis.year}年国勢調査基準` : "基準年は出典を参照";
}

export function ageLabel(data: PopulationAgeWardPayload) {
  return `${data.latest_census_base_year}年国勢調査基準${data.latest_is_provisional ? "・暫定値" : ""}`;
}

export function monthlyTiming(data: PopulationWardMonthlyPayload) {
  return `${data.latest_date} 現在・毎月更新`;
}

export function annualTiming(date: string, provisional = false) {
  return `${date} 現在・年1回更新${provisional ? "・暫定値" : ""}`;
}

export function ageTiming(data: PopulationAgeWardPayload) {
  return annualTiming(data.latest_date, data.latest_is_provisional);
}
