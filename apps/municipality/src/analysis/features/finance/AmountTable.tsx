import type { FinanceCategoryItem } from "../../lib/api";

type Row = { label: string; amounts: (number | null)[] };

export function AmountTable({
  title,
  columns,
  rows,
  first = "年度",
}: {
  title: string;
  columns: string[];
  rows: Row[];
  first?: string;
}) {
  return (
    <table className="w-full border-collapse text-slate-800">
      <caption className="text-start font-semibold py-2">{title}（千円）</caption>
      <thead>
        <tr className="border-b border-slate-300">
          <th scope="col" className="p-1.5 text-start">
            {first}
          </th>
          {columns.map((name) => (
            <th key={name} scope="col" className="p-1.5 text-end">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, amounts }, index) => (
          <tr key={label + index} className="border-b border-slate-200">
            <th scope="row" className="p-1.5 text-start">
              {label}
            </th>
            {amounts.map((amount, i) => (
              <td key={columns[i]} className="p-1.5 text-end tabular-nums whitespace-nowrap">
                {amount?.toLocaleString("ja-JP", { maximumFractionDigits: 3 }) ?? "—"}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function CategoryTable({ title, items }: { title: string; items: FinanceCategoryItem[] }) {
  return (
    <AmountTable
      title={title}
      first="区分"
      columns={["金額"]}
      rows={items.map((item) => ({ label: item.category, amounts: [item.amount_thousand_yen] }))}
    />
  );
}
