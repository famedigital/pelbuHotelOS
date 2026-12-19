import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildGuestCheckHtml } from "./pos-thermal-print";

describe("pos-thermal-print", () => {
  it("builds guest check with tax stack and escaped names", () => {
    const html = buildGuestCheckHtml({
      title: "Guest check",
      billNo: "INV-POS-1",
      tableLabel: "T1",
      roomNumber: "101",
      guestName: 'A & B <Test>',
      lines: [{ name: "Ema & Datsi", qty: 2, netUnit: 250 }],
      net: 500,
      sc: 50,
      bst: 55,
      total: 605,
      tender: "cash",
      paid: 1000,
      changeGiven: 395,
      statusLabel: "SETTLED",
    });
    assert.match(html, /80mm/);
    assert.match(html, /SETTLED/);
    assert.match(html, /INV-POS-1/);
    assert.match(html, /Ema &amp; Datsi/);
    assert.match(html, /A &amp; B &lt;Test&gt;/);
    assert.match(html, /10% SC/);
    assert.match(html, /GST/);
    assert.match(html, /Total/);
    assert.match(html, /Tender/);
  });

  it("labels open check after fire", () => {
    const html = buildGuestCheckHtml({
      title: "Open check",
      tableLabel: "Counter",
      lines: [{ name: "Tea", qty: 1, netUnit: 50 }],
      net: 50,
      sc: 5,
      bst: 6,
      total: 61,
      statusLabel: "OPEN CHECK",
    });
    assert.match(html, /OPEN CHECK/);
    assert.doesNotMatch(html, /Tender/);
  });
});
