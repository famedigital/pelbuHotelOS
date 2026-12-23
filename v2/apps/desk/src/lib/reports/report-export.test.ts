import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import ExcelJS from "exceljs";
import type { ReportPayload } from "@hos-v2/domain/reports";
import { buildReportWorkbook } from "./export-excel";
import { reportPayloadToCsv } from "./export-csv";
import { reportPrintHtml } from "./export-pdf";
import { formatReportValue, reportFileStem } from "./report-format";

const payload: ReportPayload = {
  meta: {
    id: "revenue_by_department",
    title: "Revenue by department",
    description: "test",
    category: "revenue",
    tier: "daily",
    rangeKind: "range",
    compare: true,
    columns: [
      { key: "department", label: "Department", type: "text" },
      { key: "net", label: "Net", type: "money", total: true },
      { key: "share", label: "Share", type: "pct" },
    ],
  },
  range: { from: "2026-12-01", to: "2026-12-23" },
  compareRange: { from: "2026-11-08", to: "2026-11-30" },
  rows: [
    { department: "Rooms <b>", net: 125000.5, share: 80 },
    { department: "=HYPERLINK(\"x\")", net: -250, share: 20 },
  ],
  totals: { department: "Total", net: 124750.5, share: null },
  kpis: [{ key: "net", label: "Net revenue", type: "money", value: 124750.5, compareValue: 100000 }],
  chart: null,
  notes: ["Dates before 23 Dec 2026 were backfilled."],
  truncated: false,
  generatedAt: "2026-12-23T12:00:00.000Z",
  property: { id: "p1", name: "Hotel Lobesa", tpn: "LAA00012" },
};

describe("report exports", () => {
  it("formats values for display", () => {
    assert.equal(formatReportValue(1234567.5, "money"), "12,34,567.50");
    assert.equal(formatReportValue(12.345, "pct"), "12.3%");
    assert.equal(formatReportValue(null, "money"), "");
    assert.equal(reportFileStem(payload), "Hotel-Lobesa_revenue_by_department_2026-12-01_to_2026-12-23");
  });

  it("xlsx keeps numbers numeric with formats, letterhead, totals and notes", async () => {
    const buf = await buildReportWorkbook([payload, payload]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    assert.equal(wb.worksheets.length, 2);
    assert.notEqual(wb.worksheets[0]!.name, wb.worksheets[1]!.name);
    const ws = wb.worksheets[0]!;
    assert.match(String(ws.getCell(1, 1).value), /Hotel Lobesa · TPN LAA00012/);
    assert.equal(ws.getCell(2, 1).value, "Revenue by department");
    assert.match(String(ws.getCell(4, 1).value), /Net revenue: 1,24,750.50 \(vs 1,00,000.00\)/);
    assert.equal(ws.getCell(6, 2).value, "Net");
    assert.equal(ws.getCell(7, 2).value, 125000.5);
    assert.match(String(ws.getCell(7, 2).numFmt), /#,##0.00/);
    assert.equal(ws.getCell(8, 2).value, -250);
    assert.equal(ws.getCell(9, 1).value, "Total");
    assert.equal(ws.getCell(9, 2).value, 124750.5);
    assert.match(String(ws.getCell(11, 1).value), /^Note: Dates before/);
  });

  it("csv has a preamble and guards formula injection", () => {
    const csv = reportPayloadToCsv(payload);
    const lines = csv.replace(/^\uFEFF/, "").split("\r\n");
    assert.equal(lines[0], "Hotel Lobesa · TPN LAA00012");
    assert.equal(lines[4], "Department,Net,Share");
    assert.ok(lines[6]!.startsWith(`"'=HYPERLINK`));
    assert.equal(lines[7], "Total,124750.5,");
  });

  it("print html escapes text and carries totals, KPIs, notes and sign-off", () => {
    const html = reportPrintHtml([payload]);
    assert.ok(html.includes("Rooms &lt;b&gt;"));
    assert.ok(!html.includes("Rooms <b>"));
    assert.ok(html.includes("<tfoot>"));
    assert.ok(html.includes("▲ 24.8%"));
    assert.ok(html.includes("Approved by"));
    assert.ok(html.includes("backfilled"));
  });
});
