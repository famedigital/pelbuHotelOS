import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FiscalDoc } from "./extras-store.js";
import { buildGstSalesIncomeRows, buildIncomeRows } from "./finance-reports.js";

const filter = {
  from: "2026-01-01",
  to: "2026-12-31",
  query: "",
  status: "all" as const,
  dept: "all" as const,
};

describe("GST sales register (RRCO)", () => {
  it("includes void rows and unpaid credit INV; excludes folio double-count", () => {
    const fiscalDocs: FiscalDoc[] = [
      {
        id: "a",
        kind: "INV",
        docNo: "INV-2026-0001",
        party: "Agent A",
        partyType: "agent",
        amount: 10_000,
        status: "issued",
        settlementStatus: "unpaid",
        at: "2026-11-01T10:00:00.000Z",
      },
      {
        id: "b",
        kind: "INV",
        docNo: "INV-2026-0002",
        party: "Agent A",
        partyType: "agent",
        amount: 5_000,
        status: "void",
        settlementStatus: "unpaid",
        at: "2026-11-02T10:00:00.000Z",
      },
      {
        id: "c",
        kind: "RCP",
        docNo: "RCP-2026-00001",
        party: "Agent A",
        partyType: "agent",
        amount: 10_000,
        status: "issued",
        settlementStatus: "paid",
        at: "2026-11-03T10:00:00.000Z",
      },
    ];
    const rows = buildGstSalesIncomeRows({ fiscalDocs, filter });
    assert.equal(rows.length, 2);
    assert.ok(rows.some((r) => r.ref.includes("VOID")));
    assert.equal(
      rows.find((r) => r.ref === "INV-2026-0001")?.status,
      "unpaid",
    );
    const income = buildIncomeRows({ stays: [], fiscalDocs, filter });
    assert.equal(income.length, 2);
  });
});
