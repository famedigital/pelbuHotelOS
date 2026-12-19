import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applySettlementPayment,
  assertNightAuditFiscalBoundary,
  buildGstSalesRows,
  formatRcp,
  reissueAfterVoid,
  sumNetGstSales,
  voidSealedFiscalDoc,
  type SealedFiscalDoc,
} from "./index.js";

function baseDoc(over: Partial<SealedFiscalDoc> = {}): SealedFiscalDoc {
  return {
    id: "fd-1",
    propertyId: "p1",
    folioId: "f1",
    kind: "INV",
    docNo: "INV-2026-0001",
    status: "issued",
    settlementStatus: "unpaid",
    amount: 10_000,
    party: "Soul Trip",
    partyType: "agent",
    at: "2026-11-14T10:00:00.000Z",
    ...over,
  };
}

describe("fiscal sealed + sales", () => {
  it("formats RCP gapless style", () => {
    assert.equal(formatRcp(7, 2026), "RCP-2026-00007");
  });

  it("includes void rows in sales register with netSales 0", () => {
    const docs = [
      baseDoc(),
      baseDoc({
        id: "fd-2",
        docNo: "INV-2026-0002",
        status: "void",
        amount: 5_000,
      }),
      baseDoc({
        id: "fd-rcp",
        kind: "RCP",
        docNo: "RCP-2026-00001",
        amount: 10_000,
      }),
    ];
    const rows = buildGstSalesRows(docs);
    assert.equal(rows.length, 2);
    assert.equal(rows.find((r) => r.docNo === "INV-2026-0002")?.voided, true);
    assert.equal(rows.find((r) => r.docNo === "INV-2026-0002")?.netSales, 0);
    assert.equal(sumNetGstSales(rows), 10_000);
  });

  it("credit INV stays in sales unpaid; settlement does not change amount", () => {
    const issued = baseDoc({ settlementStatus: "unpaid" });
    const rows = buildGstSalesRows([issued]);
    assert.equal(rows[0]?.settlement, "unpaid");
    assert.equal(rows[0]?.netSales, 10_000);

    const settled = applySettlementPayment(issued, {
      payAmount: 10_000,
      tender: "bank",
      externalRef: "BNB-UTR-99",
      rcpDocNo: "RCP-2026-00001",
    });
    assert.equal(settled.ok, true);
    if (!settled.ok) return;
    assert.equal(settled.doc.amount, 10_000);
    assert.equal(settled.doc.settlementStatus, "paid");
    assert.equal(settled.doc.rcpDocNo, "RCP-2026-00001");
    assert.equal(settled.doc.externalRef, "BNB-UTR-99");
  });

  it("void retains serial; reissue gets new docNo", () => {
    const voided = voidSealedFiscalDoc(baseDoc(), "wrong guest name");
    assert.equal(voided.ok, true);
    if (!voided.ok) return;
    assert.equal(voided.doc.docNo, "INV-2026-0001");
    assert.equal(voided.doc.status, "void");
    assert.equal(voided.doc.amount, 10_000);

    const next = reissueAfterVoid(voided.doc, {
      id: "fd-3",
      docNo: "INV-2026-0003",
    });
    assert.equal(next.ok, true);
    if (!next.ok) return;
    assert.equal(next.superseded.status, "superseded");
    assert.equal(next.reissued.docNo, "INV-2026-0003");
    assert.equal(next.reissued.settlementStatus, "unpaid");
    assert.equal(next.reissued.amount, 10_000);
  });

  it("night audit boundary rejects fiscal side effects", () => {
    assert.equal(assertNightAuditFiscalBoundary({}).ok, true);
    assert.equal(
      assertNightAuditFiscalBoundary({ issuedFiscalDocs: 1 }).ok,
      false,
    );
    assert.equal(
      assertNightAuditFiscalBoundary({ markedFiscalPaid: 1 }).ok,
      false,
    );
  });
});
