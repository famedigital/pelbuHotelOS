import type { ReportColType, ReportPayload } from "@hos-v2/domain/reports";
import { rangeLabel } from "@hos-v2/domain/reports";

const nu = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const qty = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

/** Display string for a report cell / KPI (tabular, Nu without symbol in grids). */
export function formatReportValue(v: string | number | null | undefined, type: ReportColType): string {
  if (v === null || v === undefined || v === "") return "";
  if (type === "text" || type === "date") return String(v);
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return String(v);
  if (type === "money") return nu.format(n);
  if (type === "int") return int.format(n);
  if (type === "qty") return qty.format(n);
  return `${n.toFixed(1)}%`;
}

export function isNumericType(t: ReportColType): boolean {
  return t === "money" || t === "int" || t === "qty" || t === "pct";
}

export function reportFileStem(p: ReportPayload): string {
  const slug = p.property.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const period = p.range.from === p.range.to ? p.range.to : `${p.range.from}_to_${p.range.to}`;
  return `${slug}_${p.meta.id}_${period}`;
}

export function periodText(p: ReportPayload): string {
  const base = p.meta.rangeKind === "as_of" ? `As of ${p.range.to}` : rangeLabel(p.range);
  return p.compareRange ? `${base} · compared with ${rangeLabel(p.compareRange)}` : base;
}

export function thimphuStamp(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Asia/Thimphu",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
