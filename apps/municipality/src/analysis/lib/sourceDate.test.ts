import { expect, it } from "vitest";
import { sourceDate } from "./sourceDate";

it("distinguishes a verified source date from the latest retrieval", () => {
  expect(sourceDate({ source_last_updated: "2026-12-07" })).toBe("原資料更新日 2026-12-07");
  expect(sourceDate({ source_last_updated: null, source_fetched_at: "2026-12-28T12:00:00Z" })).toBe(
    "最終取得日 2026-12-28 UTC",
  );
  expect(sourceDate({ source_last_updated: null })).toBe("原資料更新日 未確認");
});
