/**
 * Report → A4 print document (browser "Save as PDF"). Several payloads print as one
 * pack, each report starting on a new page.
 */
import type { ReportPayload, ReportRow } from "@hos-v2/domain/reports";
import { deltaPct } from "@hos-v2/domain/reports";
import { escapePrintHtml as esc, printHtmlDocument } from "../print-html";
import { formatReportValue, isNumericType, periodText, thimphuStamp } from "./report-format";

const CSS = `
@page { size: A4 landscape; margin: 12mm 10mm 14mm; @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt system-ui, sans-serif; color: #6b6258; } }
* { box-sizing: border-box; }
body { font: 9.5pt/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1c1917; margin: 0; }
.report { break-after: page; }
.report:last-child { break-after: auto; }
.lh { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #2f2419; padding-bottom: 6px; margin-bottom: 8px; }
.lh .hotel { font-size: 10pt; font-weight: 700; color: #a67c3d; letter-spacing: .02em; }
.lh h1 { font-size: 15pt; margin: 2px 0 0; }
.lh .meta { text-align: right; font-size: 8pt; color: #6b6258; }
.kpis { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 6px; margin: 8px 0 10px; }
.kpi { border: 1px solid #d6cfc4; border-radius: 4px; padding: 5px 7px; }
.kpi .l { font-size: 7.5pt; color: #6b6258; text-transform: uppercase; letter-spacing: .04em; }
.kpi .v { font-size: 11.5pt; font-weight: 700; font-variant-numeric: tabular-nums; }
.kpi .c { font-size: 7.5pt; color: #6b6258; }
.up { color: #047857; } .down { color: #b91c1c; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
thead { display: table-header-group; }
th { background: #2f2419; color: #fff; font-weight: 600; font-size: 8.5pt; padding: 4px 6px; text-align: left; }
td { padding: 3px 6px; border-bottom: 1px solid #ebe5dc; vertical-align: top; }
tbody tr:nth-child(even) td { background: #faf6ee; }
tr { break-inside: avoid; }
.num { text-align: right; white-space: nowrap; }
.neg { color: #b91c1c; }
tfoot td { font-weight: 700; border-top: 1.5px solid #2f2419; border-bottom: 3px double #2f2419; background: #fff; }
.empty { padding: 18px; text-align: center; color: #6b6258; font-style: italic; border: 1px dashed #d6cfc4; }
.notes { margin-top: 8px; font-size: 8pt; color: #6b6258; }
.notes li { margin: 2px 0; }
.sign { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 28px; font-size: 8pt; color: #6b6258; break-inside: avoid; }
.sign div { border-top: 1px solid #1c1917; padding-top: 3px; }
.foot { margin-top: 10px; font-size: 7.5pt; color: #6b6258; }
`;

function cells(p: ReportPayload, row: ReportRow, tag: "td"): string {
  return p.meta.columns
    .map((c) => {
      const raw = row[c.key];
      const numeric = isNumericType(c.type);
      const neg = numeric && typeof raw === "number" && raw < 0;
      const cls = [numeric ? "num" : "", neg ? "neg" : ""].filter(Boolean).join(" ");
      return `<${tag}${cls ? ` class="${cls}"` : ""}>${esc(formatReportValue(raw, c.type))}</${tag}>`;
    })
    .join("");
}

function kpiHtml(p: ReportPayload): string {
  if (p.kpis.length === 0) return "";
  return `<div class="kpis">${p.kpis
    .map((k) => {
      const d = k.compareValue === undefined ? null : deltaPct(k.value, k.compareValue);
      const cmp =
        k.compareValue === undefined || k.compareValue === null
          ? ""
          : `<div class="c">vs ${esc(formatReportValue(k.compareValue, k.type))}${
              d === null ? "" : ` <span class="${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(1)}%</span>`
            }</div>`;
      return `<div class="kpi"><div class="l">${esc(k.label)}</div><div class="v">${esc(formatReportValue(k.value, k.type))}</div>${cmp}</div>`;
    })
    .join("")}</div>`;
}

export function reportPrintSection(p: ReportPayload, preparedBy: string): string {
  const head = p.meta.columns
    .map((c) => `<th${isNumericType(c.type) ? ' class="num"' : ""}>${esc(c.label)}</th>`)
    .join("");
  const body =
    p.rows.length === 0
      ? ""
      : p.rows.map((r) => `<tr>${cells(p, r, "td")}</tr>`).join("");
  const foot = p.totals ? `<tfoot><tr>${cells(p, p.totals, "td")}</tr></tfoot>` : "";
  const notes = [...p.notes, ...(p.truncated ? ["Rows were cut at the server limit — export to Excel with a narrower period for the full list."] : [])];
  return `<section class="report">
  <header class="lh">
    <div>
      <div class="hotel">${esc(p.property.name)}${p.property.tpn ? ` · TPN ${esc(p.property.tpn)}` : ""}</div>
      <h1>${esc(p.meta.title)}</h1>
    </div>
    <div class="meta">${esc(periodText(p))}<br/>Generated ${esc(thimphuStamp(p.generatedAt))} (Asia/Thimphu)${preparedBy ? `<br/>${esc(preparedBy)}` : ""}</div>
  </header>
  ${kpiHtml(p)}
  ${
    p.rows.length === 0
      ? `<div class="empty">No records for this period.</div>`
      : `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>`
  }
  ${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
  <div class="sign"><div>Prepared by</div><div>Checked by</div><div>Approved by</div></div>
  <div class="foot">Hotel OS · Currency Nu (BTN) · Figures from posted server records</div>
</section>`;
}

export function reportPrintHtml(payloads: ReportPayload[], opts: { preparedBy?: string; title?: string } = {}): string {
  if (payloads.length === 0) throw new Error("Nothing to print");
  const title = opts.title ?? payloads[0]!.meta.title;
  return `<!doctype html><html><head><meta charset="utf-8"/><title>${esc(title)}</title><style>${CSS}</style></head><body>${payloads
    .map((p) => reportPrintSection(p, opts.preparedBy ?? ""))
    .join("")}</body></html>`;
}

export function printReports(payloads: ReportPayload[], opts: { preparedBy?: string; title?: string } = {}): void {
  printHtmlDocument(reportPrintHtml(payloads, opts), opts.title ?? payloads[0]?.meta.title ?? "Report");
}
