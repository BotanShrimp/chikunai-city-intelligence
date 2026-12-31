export type Site = {
  geographyId: string;
  hostname: string;
  features: string[];
  series: Record<string, string>;
  extensions: string[];
};
export type Region = {
  id: string;
  code: string;
  name_ja: string;
  slug: string;
  level: string;
  parent_id: string | null;
  display_order: number;
  valid_from: string | null;
  valid_to: string | null;
};
