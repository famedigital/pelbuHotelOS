import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FACTORY_INVOICE_DESIGN,
  invoiceDesignWithPropertyDefaults,
  parseInvoiceDesign,
} from "./invoice-design.ts";

describe("invoice design", () => {
  it("keeps saved letterhead toggles when prepared-by fields are absent", () => {
    const { preparedByName: _name, preparedByDesignation: _title, ...legacy } = FACTORY_INVOICE_DESIGN;
    const parsed = parseInvoiceDesign({
      ...legacy,
      showBankQr: false,
    });
    assert.equal(parsed.showBankQr, false);
    assert.equal(parsed.preparedByName, "");
    assert.equal(parsed.preparedByDesignation, "");
  });

  it("fills Punatshangchu prepared-by defaults until the studio saves a name", () => {
    const filled = invoiceDesignWithPropertyDefaults(FACTORY_INVOICE_DESIGN, true);
    assert.equal(filled.preparedByName, "DN Sharma");
    assert.equal(filled.preparedByDesignation, "MANAGER");
    const other = invoiceDesignWithPropertyDefaults(FACTORY_INVOICE_DESIGN, false);
    assert.equal(other.preparedByName, "");
  });
});
