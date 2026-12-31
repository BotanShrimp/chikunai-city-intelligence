import prefectures from "./prefectures.json" with { type: "json" };
import registered from "./registered.json" with { type: "json" };

export const municipalities = registered;
export const previewId = "jp-141003";

interface PortalLink {
  title: string;
  url: string;
}

interface PrefectureRegistration {
  geographyId: string;
  hostname: string;
  portal?: { officialStatistics?: PortalLink; directorySource?: PortalLink };
  directory?: { code: string; name: string; kana: string }[];
}

export const prefectureRegistrations: PrefectureRegistration[] = prefectures;
