export function sourceDate(data: {
  source_last_updated: string | null;
  source_fetched_at?: string;
}) {
  if (data.source_last_updated) return `原資料更新日 ${data.source_last_updated}`;
  if (data.source_fetched_at) return `最終取得日 ${data.source_fetched_at.slice(0, 10)} UTC`;
  return "原資料更新日 未確認";
}
