/**
 * DRC GST Excel sheet builders (COPY from GoKora POS) — no Indian tax columns.
 */

export type GstWorkbookSheet = {
  name: string;
  rows: Array<Array<string | number | null>>;
};

export type GstWorkbookSale = {
  serial: string;
  at: string;
  partyName?: string;
  mop: string;
  journal?: string;
  totalNu: number;
  gstNu: number;
};

export type GstWorkbookPurchase = {
  billRef: string;
  supplierName: string;
  mode: string;
  landedAt: string;
  taxableNu: number;
  gstNu: number;
  totalNu: number;
};

export type GstWorkbookBankLine = {
  txnDate: string;
  description: string;
  debitNu: number;
  creditNu: number;
  matchStatus: string;
  remarkCode: string;
};

export function buildGstWorkbook(input: {
  propertyName: string;
  periodYm: string;
  tpn?: string;
  outputGstNu: number;
  inputGstNu: number;
  netPayableNu: number;
  remittedNu: number;
  sales: GstWorkbookSale[];
  purchases: GstWorkbookPurchase[];
  bankLines: GstWorkbookBankLine[];
}): GstWorkbookSheet[] {
  const summary: GstWorkbookSheet = {
    name: "Summary",
    rows: [
      ["Property", input.propertyName],
      ["Period", input.periodYm],
      ["TPN", input.tpn || ""],
      [],
      ["Output GST Nu", input.outputGstNu],
      ["Input GST Nu", input.inputGstNu],
      ["Net payable Nu", input.netPayableNu],
      ["Remitted Nu", input.remittedNu],
      ["Remaining Nu", Math.max(0, input.netPayableNu - input.remittedNu)],
    ],
  };

  const sales: GstWorkbookSheet = {
    name: "Sales",
    rows: [
      ["Serial", "Date", "Party", "MOP", "Journal", "Total Nu", "GST Nu"],
      ...input.sales.map((s) => [
        s.serial,
        s.at,
        s.partyName || "",
        s.mop,
        s.journal || "",
        s.totalNu,
        s.gstNu,
      ]),
    ],
  };

  const purchases: GstWorkbookSheet = {
    name: "Purchases",
    rows: [
      ["Bill", "Supplier", "Mode", "Date", "Taxable Nu", "GST Nu", "Total Nu"],
      ...input.purchases.map((p) => [
        p.billRef,
        p.supplierName,
        p.mode,
        p.landedAt,
        p.taxableNu,
        p.gstNu,
        p.totalNu,
      ]),
    ],
  };

  const bank: GstWorkbookSheet = {
    name: "Bank",
    rows: [
      ["Date", "Description", "Debit Nu", "Credit Nu", "Match", "Remark"],
      ...input.bankLines.map((b) => [
        b.txnDate,
        b.description,
        b.debitNu,
        b.creditNu,
        b.matchStatus,
        b.remarkCode,
      ]),
    ],
  };

  return [summary, sales, purchases, bank];
}

/** CSV export helper for a single sheet (desk download without xlsx dep). */
export function sheetToCsv(sheet: GstWorkbookSheet): string {
  return sheet.rows
    .map((row) =>
      row
        .map((cell) => {
          const raw = cell == null ? "" : String(cell);
          if (/[",\n]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
          return raw;
        })
        .join(","),
    )
    .join("\n");
}
