/**
 * Report → .xlsx (ExcelJS, loaded on demand so it stays off the desk's first paint).
 * One sheet per report; a pack export puts several reports in one workbook.
 * Re-typed from GoKora POS `lib/reports/excel-export.ts`, Hotel OS letterhead.
 */
import type ExcelJS from "exceljs";
import type { ReportColType, ReportPayload, ReportRow } from "@hos-v2/domain/reports";
import { downloadBlob, formatReportValue, periodText, reportFileStem, thimphuStamp } from "./report-format";

const ESPRESSO = "FF2F2419";
const BRASS = "FFA67C3D";
const IVORY = "FFFAF6EE";
const WHITE = "FFFFFFFF";
const INK = "FF1C1917";
const MUTE = "FF6B6258";
const RULE = "FFD6CFC4";

const HEADER_ROW = 6;

function numFmt(t: ReportColType): string | undefined {
  if (t === "money") return "#,##0.00;[Red]-#,##0.00";
  if (t === "int") return "#,##0";
  if (t === "qty") return "#,##0.###";
  if (t === "pct") return '0.0"%"';
  return undefined;
}

function clean(v: string): string {
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function sheetName(title: string, used: Set<string>): string {
  const base = clean(title).replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Report";
  let name = base;
  let i = 2;
  while (used.has(name.toLowerCase())) name = `${base.slice(0, 26)} ${i++}`;
  used.add(name.toLowerCase());
  return name;
}

function setCell(cell: ExcelJS.Cell, raw: string | number | null | undefined, type: ReportColType) {
  if (raw === null || raw === undefined || raw === "") {
    cell.value = "";
    return;
  }
  if (type !== "text" && type !== "date") {
    const n = typeof raw === "number" ? raw : Number(raw);
    if (Number.isFinite(n)) {
      cell.value = n;
      const f = numFmt(type);
      if (f) cell.numFmt = f;
      cell.alignment = { horizontal: "right", vertical: "middle" };
      return;
    }
  }
  cell.value = clean(String(raw));
  cell.alignment = { vertical: "middle" };
}

function addReportSheet(wb: ExcelJS.Workbook, p: ReportPayload, used: Set<string>, preparedBy: string) {
  const cols = p.meta.columns;
  const n = Math.max(1, cols.length);
  const ws = wb.addWorksheet(sheetName(p.meta.title, used), {
    views: [{ state: "frozen", ySplit: HEADER_ROW, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
      printTitlesRow: `${HEADER_ROW}:${HEADER_ROW}`,
    },
    headerFooter: {
      oddFooter: `&L${clean(p.property.name)} · ${clean(p.meta.title)}&RPage &P of &N`,
    },
  });

  const banner = (row: number, text: string, font: Partial<ExcelJS.Font>) => {
    ws.mergeCells(row, 1, row, n);
    const c = ws.getCell(row, 1);
    c.value = clean(text);
    c.font = { name: "Calibri", ...font };
    c.alignment = { vertical: "middle" };
  };

  banner(1, `${p.property.name}${p.property.tpn ? ` · TPN ${p.property.tpn}` : ""}`, {
    size: 11,
    bold: true,
    color: { argb: BRASS },
  });
  banner(2, p.meta.title, { size: 15, bold: true, color: { argb: INK } });
  banner(3, `${periodText(p)} · Generated ${thimphuStamp(p.generatedAt)} (Asia/Thimphu)${preparedBy ? ` · ${preparedBy}` : ""}`, {
    size: 9,
    color: { argb: MUTE },
  });
  banner(
    4,
    p.kpis
      .map((k) => {
        const cur = formatReportValue(k.value, k.type);
        const cmp =
          k.compareValue !== undefined && k.compareValue !== null
            ? ` (vs ${formatReportValue(k.compareValue, k.type)})`
            : "";
        return `${k.label}: ${cur}${cmp}`;
      })
      .join("   ·   "),
    { size: 10, bold: true, color: { argb: ESPRESSO } },
  );
  ws.getRow(5).height = 6;

  const header = ws.getRow(HEADER_ROW);
  header.height = 22;
  cols.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.label;
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: WHITE } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ESPRESSO } };
    cell.alignment = { vertical: "middle", horizontal: c.type === "text" || c.type === "date" ? "left" : "right", wrapText: true };
  });

  const writeRow = (rowIdx: number, row: ReportRow, zebra: boolean, bold: boolean) => {
    const r = ws.getRow(rowIdx);
    cols.forEach((c, i) => {
      const cell = r.getCell(i + 1);
      setCell(cell, row[c.key], c.type);
      cell.font = { name: "Calibri", size: 10, bold, color: { argb: INK } };
      if (zebra) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: IVORY } };
      cell.border = bold
        ? { top: { style: "medium", color: { argb: ESPRESSO } }, bottom: { style: "double", color: { argb: ESPRESSO } } }
        : { bottom: { style: "hair", color: { argb: RULE } } };
    });
  };

  p.rows.forEach((row, i) => writeRow(HEADER_ROW + 1 + i, row, i % 2 === 1, false));
  let next = HEADER_ROW + 1 + p.rows.length;
  if (p.totals) {
    writeRow(next, p.totals, false, true);
    next += 1;
  }
  if (p.rows.length > 0) {
    ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW + p.rows.length, column: n } };
  } else {
    banner(next, "No records for this period.", { size: 10, italic: true, color: { argb: MUTE } });
    next += 1;
  }

  next += 1;
  for (const note of p.notes) {
    banner(next, `Note: ${note}`, { size: 9, italic: true, color: { argb: MUTE } });
    ws.getRow(next).height = 28;
    ws.getCell(next, 1).alignment = { wrapText: true, vertical: "top" };
    next += 1;
  }
  banner(next, "Hotel OS · Currency Nu (BTN) · Figures from posted server records", {
    size: 8,
    italic: true,
    color: { argb: MUTE },
  });

  cols.forEach((c, i) => {
    let max = c.label.length;
    for (const row of p.rows.slice(0, 200)) {
      const len = formatReportValue(row[c.key], c.type).length;
      if (len > max) max = len;
    }
    ws.getColumn(i + 1).width = Math.min(c.width ?? 40, Math.max(9, max + 2));
  });
}

export async function buildReportWorkbook(
  payloads: ReportPayload[],
  opts: { preparedBy?: string } = {},
): Promise<ArrayBuffer> {
  if (payloads.length === 0) throw new Error("Nothing to export");
  const mod = await import("exceljs");
  const ExcelJSRuntime = (mod as unknown as { default?: typeof ExcelJS }).default ?? (mod as unknown as typeof ExcelJS);
  const wb = new ExcelJSRuntime.Workbook();
  wb.creator = "Hotel OS";
  wb.created = new Date(payloads[0]!.generatedAt);
  const used = new Set<string>();
  for (const p of payloads) addReportSheet(wb, p, used, opts.preparedBy ?? "");
  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

export async function downloadReportExcel(
  payloads: ReportPayload[],
  opts: { preparedBy?: string; filename?: string } = {},
): Promise<void> {
  const buf = await buildReportWorkbook(payloads, opts);
  const name = opts.filename ?? `${reportFileStem(payloads[0]!)}.xlsx`;
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    name,
  );
}
