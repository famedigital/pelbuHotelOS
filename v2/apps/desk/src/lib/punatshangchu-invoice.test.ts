import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPunatshangchuBillRows,
  formatPunaInvoiceDate,
  formatPunaMoney,
  formatPunaSealDate,
  isPunatshangchuCottagesPaper,
  punaBillStatus,
  sumPunatshangchuBillRows,
  type PunatshangchuFolioLine,
} from "./punatshangchu-invoice";

test("Punatshangchu Cottages paper matches cottage slug and name only", () => {
  assert.equal(
    isPunatshangchuCottagesPaper({ slug: "punatshangchu-cottage" }),
    true,
  );
  assert.equal(
    isPunatshangchuCottagesPaper({ name: "Punatshangchu Cottages" }),
    true,
  );
  assert.equal(
    isPunatshangchuCottagesPaper({
      slug: "punatshangchu",
      name: "Hotel Puna Tshang Chu",
    }),
    false,
  );
  assert.equal(isPunatshangchuCottagesPaper({ slug: "demo-hotel" }), false);
});

test("invoice dates match the paper stationery", () => {
  assert.equal(formatPunaInvoiceDate("2026-12-23"), "23-Dec-2026");
  assert.equal(formatPunaSealDate("2026-12-23"), "23/12/2026");
  assert.equal(formatPunaMoney(6930), "6,930.00");
});

test("unpaid agency bill prints Credit like the paper sample", () => {
  assert.equal(
    punaBillStatus({ balance: 6930, paid: 0, agencyBill: true }),
    "Credit",
  );
  assert.equal(
    punaBillStatus({ balance: 0, paid: 6930, agencyBill: true }),
    "Paid",
  );
});

function line(
  partial: Pick<
    PunatshangchuFolioLine,
    | "id"
    | "kind"
    | "description"
    | "netAmount"
    | "scAmount"
    | "bstAmount"
    | "totalAmount"
  >,
): PunatshangchuFolioLine {
  return {
    voided: false,
    stream: "master",
    ...partial,
  };
}

test("room and restaurant bills keep SC, GST, and inclusive amount", () => {
  const rows = buildPunatshangchuBillRows([
    {
      confirmationNo: "PS-2026-2794",
      folioNo: "PCFN01567",
      roomNumber: "12",
      source: "agent",
      agencyName: "AD - Atlas Discovery Gateways",
      typeName: "Deluxe Double Room",
      nights: 2,
      checkIn: "2026-12-22",
      checkOut: "2026-12-24",
      stream: "master",
      balance: 6930,
      paid: 0,
      lines: [
        line({
          id: "room-1",
          kind: "room",
          description: "Deluxe Double Room",
          netAmount: 2800,
          scAmount: 280,
          bstAmount: 154,
          totalAmount: 3234,
        }),
        line({
          id: "fb-1",
          kind: "fb",
          description: "Dinner rate PTC 2026*4*500=2000",
          netAmount: 2000,
          scAmount: 200,
          bstAmount: 110,
          totalAmount: 2310,
        }),
        line({
          id: "fb-2",
          kind: "fb",
          description: "Breakfast rate (Regional)*4*300=1200",
          netAmount: 1200,
          scAmount: 120,
          bstAmount: 66,
          totalAmount: 1386,
        }),
      ],
    },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.billType, "Room");
  assert.equal(rows[0]?.sc, 280);
  assert.equal(rows[0]?.gst, 154);
  assert.equal(rows[0]?.amount, 3234);
  assert.equal(rows[0]?.status, "Credit");
  assert.match(rows[0]?.items[0] ?? "", /Deluxe Double Room:1 room\(s\)\*2 night\(s\)\*1400=2800/);
  assert.equal(rows[1]?.billType, "Restaurant");
  assert.equal(rows[1]?.net, 3200);
  assert.equal(rows[1]?.sc, 320);
  assert.equal(rows[1]?.gst, 176);
  assert.equal(rows[1]?.amount, 3696);
  const totals = sumPunatshangchuBillRows(rows);
  assert.equal(totals.net, 6000);
  assert.equal(totals.sc, 600);
  assert.equal(totals.gst, 330);
  assert.equal(totals.amount, 6930);
});
