import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parsePosBillPaper,
  whatsappBillUrl,
  whatsappPhoneDigits,
} from "./pos-bill-output";
import { buildGuestCheckHtml, buildGuestCheckText } from "./pos-thermal-print";

const slip = {
  title: "TAX INVOICE",
  billNo: "INV-POS-2026-0009",
  tableLabel: "T4",
  lines: [{ name: "Ema datshi", qty: 1, netUnit: 400 }],
  net: 400,
  sc: 40,
  bst: 22,
  total: 462,
  tender: "cash 462",
  statusLabel: "SETTLED" as const,
};

describe("pos bill output", () => {
  it("parses A4, thermal, and WhatsApp paper choices", () => {
    assert.equal(parsePosBillPaper("a4"), "a4");
    assert.equal(parsePosBillPaper("thermal"), "thermal");
    assert.equal(parsePosBillPaper("whatsapp"), "whatsapp");
    assert.equal(parsePosBillPaper("letter"), "thermal");
  });

  it("prints A4 guest checks on A4 paper", () => {
    const html = buildGuestCheckHtml({ ...slip, paper: "a4" });
    assert.match(html, /size: A4/);
    assert.match(html, /186mm/);
    assert.doesNotMatch(html, /80mm auto/);
  });

  it("keeps thermal guest checks at 80mm", () => {
    const html = buildGuestCheckHtml({ ...slip, paper: "thermal" });
    assert.match(html, /80mm/);
  });

  it("builds a WhatsApp bill with Bhutan country code", () => {
    assert.equal(whatsappPhoneDigits("17 123 456"), "97517123456");
    const url = whatsappBillUrl("17123456", buildGuestCheckText(slip));
    assert.match(url, /^https:\/\/wa\.me\/97517123456\?text=/);
    assert.match(decodeURIComponent(url), /INV-POS-2026-0009/);
    assert.match(decodeURIComponent(url), /Ema datshi/);
  });
});
