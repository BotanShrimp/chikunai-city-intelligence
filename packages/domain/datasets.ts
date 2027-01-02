export const roleDetails: Record<string, { label: string; slug: string; domain: string }> = {
  dynamics: { label: "人口動態（月次・暦年）", slug: "population-dynamics", domain: "population" },
  monthly: { label: "人口・世帯（月次）", slug: "population-monthly", domain: "population" },
  annual: { label: "人口・世帯（年次）", slug: "population-annual", domain: "population" },
  age: { label: "年齢別人口", slug: "population-age", domain: "population" },
  general: { label: "一般会計", slug: "general-account", domain: "finance" },
  ordinary: { label: "普通会計", slug: "ordinary-account", domain: "finance" },
  debt: { label: "市債残高", slug: "municipal-debt", domain: "finance" },
};
