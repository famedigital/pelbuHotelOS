import type { ReportChart as ReportChartSpec, ReportColumn, ReportRow } from "@hos-v2/domain/reports";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatReportValue } from "../../lib/reports/report-format";

const PALETTE = ["#2f6f9f", "#a67c3d", "#10b981", "#b45309", "#7c3aed", "#ef4444", "#0f766e", "#64748b"];

const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

type Props = {
  spec: ReportChartSpec;
  rows: ReportRow[];
  columns: ReportColumn[];
};

export default function ReportChart({ spec, rows, columns }: Props) {
  const colOf = (k: string) => columns.find((c) => c.key === k);
  const typeOf = (k: string) => colOf(k)?.type ?? "money";
  const labelOf = (k: string) => colOf(k)?.label ?? k;
  const data = rows.map((r) => {
    const d: Record<string, string | number> = { [spec.x]: String(r[spec.x] ?? "") };
    for (const s of spec.series) d[s] = typeof r[s] === "number" ? (r[s] as number) : Number(r[s] ?? 0) || 0;
    return d;
  });
  const tooltipFormatter = (value: unknown, name: unknown) => {
    const key = spec.series.find((s) => labelOf(s) === name) ?? String(name);
    return formatReportValue(typeof value === "number" ? value : Number(value), typeOf(key));
  };
  const tooltipStyle = {
    background: "var(--hos-cell, #fff)",
    border: "1px solid var(--hos-line, #e5e7eb)",
    borderRadius: 8,
    fontSize: 12,
  };

  if (spec.kind === "donut") {
    const s = spec.series[0];
    if (!s) return null;
    const slices = data.filter((d) => Number(d[s]) > 0);
    return (
      <ResponsiveContainer width="100%" height={260}>
        <PieChart>
          <Pie data={slices} dataKey={s} nameKey={spec.x} innerRadius="55%" outerRadius="85%" paddingAngle={1} isAnimationActive={false}>
            {slices.map((_, i) => (
              <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(v) => formatReportValue(Number(v), typeOf(s))} contentStyle={tooltipStyle} />
          <Legend verticalAlign="middle" align="right" layout="vertical" wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    );
  }

  const common = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="var(--hos-line, #e5e7eb)" vertical={false} />
      <XAxis dataKey={spec.x} tick={{ fontSize: 11 }} tickLine={false} minTickGap={12} />
      <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => compact.format(v)} />
      <Tooltip formatter={tooltipFormatter} contentStyle={tooltipStyle} />
      {spec.series.length > 1 ? <Legend wrapperStyle={{ fontSize: 12 }} /> : null}
    </>
  );

  return (
    <ResponsiveContainer width="100%" height={260}>
      {spec.kind === "line" ? (
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          {common}
          {spec.series.map((s, i) => (
            <Line key={s} type="monotone" dataKey={s} name={labelOf(s)} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} dot={false} isAnimationActive={false} />
          ))}
        </LineChart>
      ) : (
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          {common}
          {spec.series.map((s, i) => (
            <Bar key={s} dataKey={s} name={labelOf(s)} fill={PALETTE[i % PALETTE.length]} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          ))}
        </BarChart>
      )}
    </ResponsiveContainer>
  );
}
