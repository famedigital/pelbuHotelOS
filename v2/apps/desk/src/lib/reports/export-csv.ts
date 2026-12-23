import type { ReportPayload } from "@hos-v2/domain/reports";
import { reportToCsv } from "@hos-v2/domain/reports";
import { downloadBlob, periodText, reportFileStem, thimphuStamp } from "./report-format";

export function reportPayloadToCsv(p: ReportPayload): string {
  return reportToCsv({
    preamble: [
      `${p.property.name}${p.property.tpn ? ` · TPN ${p.property.tpn}` : ""}`,
      p.meta.title,
      `${periodText(p)} · Generated ${thimphuStamp(p.generatedAt)} (Asia/Thimphu)`,
      "",
    ],
    columns: p.meta.columns,
    rows: p.rows,
    totals: p.totals,
  });
}

export function downloadReportCsv(p: ReportPayload): void {
  downloadBlob(new Blob([reportPayloadToCsv(p)], { type: "text/csv;charset=utf-8" }), `${reportFileStem(p)}.csv`);
}
