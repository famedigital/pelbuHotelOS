/**
 * 80mm guest-facing POS slips for Fire / Settle on Windows thermal (WKU/TVS).
 * Uses printHtmlDocument so Chrome does not block about:blank popups.
 */
import { escapePrintHtml, printHtmlDocument } from "./print-html";
import { inferPosPaperDept } from "./bill-sections";
import { hotelLetterheadFromStore } from "./hotel-letterhead";
import { formatPaperDocNo, ledgerSerialLine, PAPER_DEPT_LABEL } from "./paper-numbers";

export type GuestCheckLine = {
  name: string;
  qty: number;
  netUnit: number;
  station?: string | null;
  category?: string | null;
};

export type PosBillPaper = "a4" | "thermal" | "whatsapp";

export type GuestCheckSlipInput = {
  /** Property / outlet name printed at the top of the slip (never hardcoded). */
  propertyName?: string | null;
  /** A4 hotel paper or 80mm thermal. WhatsApp uses the thermal text layout as the share body. */
  paper?: Exclude<PosBillPaper, "whatsapp"> | null;
  /** OPEN CHECK after Fire; bill no after Settle */
  title: string;
  billNo?: string | null;
  tableLabel: string;
  roomNumber?: string | null;
  guestName?: string | null;
  lines: GuestCheckLine[];
  net: number;
  sc: number;
  bst: number;
  total: number;
  tender?: string | null;
  paid?: number | null;
  changeGiven?: number | null;
  statusLabel: "OPEN CHECK" | "SETTLED";
  paperNo?: string | null;
  deptTitle?: string | null;
  tpn?: string | null;
  gstTpn?: string | null;
  address?: string | null;
  phone?: string | null;
  bankAccount?: string | null;
  accountLabel?: string | null;
  email?: string | null;
  ledgerNo?: string | null;
};

function formatBtn(n: number): string {
  return `Nu ${Math.round(n).toLocaleString("en-BT")}`;
}

function slipShell(body: string, paper: "a4" | "thermal"): string {
  const a4 = paper === "a4";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>POS ${a4 ? "A4 Bill" : "Slip"}</title>
<style>
  @page { size: ${a4 ? "A4" : "80mm auto"}; margin: ${a4 ? "12mm" : "0"}; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${a4 ? "186mm" : "80mm"};
    max-width: ${a4 ? "186mm" : "80mm"};
    margin: 0 auto;
    padding: ${a4 ? "8mm 6mm" : "3mm 3mm 6mm"};
    font: ${a4 ? '14px/1.45 "Segoe UI", Arial, sans-serif' : '12px/1.35 ui-monospace, "Cascadia Mono", Consolas, monospace'};
    color: #111;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  h1 { font-size: ${a4 ? "22px" : "14px"}; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; }
  .muted { color: #444; font-size: ${a4 ? "13px" : "11px"}; }
  .rule { border-top: 1px ${a4 ? "solid" : "dashed"} #111; margin: ${a4 ? "12px 0" : "6px 0"}; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: ${a4 ? "5px 0" : "2px 0"}; vertical-align: top; }
  td.amt, th.amt { text-align: right; white-space: nowrap; }
  td.qty { width: 2.2em; text-align: center; }
  .total td { font-weight: 800; padding-top: 4px; }
  .foot { margin-top: 8px; font-size: ${a4 ? "12px" : "10px"}; color: #333; }
</style>
</head>
<body>${body}</body>
</html>`;
}

function withHotelLetterhead(input: GuestCheckSlipInput): GuestCheckSlipInput {
  try {
    const h = hotelLetterheadFromStore();
    const dept = inferPosPaperDept(input.lines, input.tableLabel);
    return {
      ...input,
      propertyName: input.propertyName?.trim() || h.hotelName,
      tpn: input.tpn ?? h.tpn,
      gstTpn: input.gstTpn ?? h.gstTpn,
      address: input.address ?? h.address,
      phone: input.phone ?? h.contact,
      bankAccount: input.bankAccount ?? h.bankAccount,
      accountLabel: input.accountLabel ?? h.accountLabel,
      email: input.email ?? h.email,
      paperNo:
        input.paperNo ??
        (input.billNo ? formatPaperDocNo({ dept, storedDocNo: input.billNo }) : null),
      deptTitle: input.deptTitle ?? `${PAPER_DEPT_LABEL[dept]} bill`,
      ledgerNo: input.ledgerNo ?? (input.billNo ? ledgerSerialLine(input.billNo) : null),
    };
  } catch (err) {
    console.error("[pos-print] letterhead unavailable", err);
    return input;
  }
}

export function buildGuestCheckHtml(raw: GuestCheckSlipInput): string {
  const input = withHotelLetterhead(raw);
  const headBits = [
    escapePrintHtml(input.tableLabel || "Walk-up"),
    input.roomNumber ? `Rm ${escapePrintHtml(input.roomNumber)}` : null,
    input.guestName ? escapePrintHtml(input.guestName) : null,
  ].filter(Boolean);

  const lineRows = input.lines
    .map((l) => {
      const amt = l.netUnit * l.qty;
      return `<tr>
        <td>${escapePrintHtml(l.name)}</td>
        <td class="qty">${l.qty}</td>
        <td class="amt">${formatBtn(amt)}</td>
      </tr>`;
    })
    .join("");

  const tenderRow =
    input.tender != null && input.tender !== ""
      ? `<tr><td colspan="2">Tender</td><td class="amt">${escapePrintHtml(input.tender)}</td></tr>`
      : "";
  const paidRow =
    input.paid != null
      ? `<tr><td colspan="2">Paid</td><td class="amt">${formatBtn(input.paid)}</td></tr>`
      : "";
  const changeRow =
    input.changeGiven != null && input.changeGiven > 0
      ? `<tr><td colspan="2">Change</td><td class="amt">${formatBtn(input.changeGiven)}</td></tr>`
      : "";

  const headerName = escapePrintHtml(input.propertyName?.trim() || "Hotel Restaurant");
  const letterBits = [
    input.address ? escapePrintHtml(input.address) : null,
    input.phone ? `Contact: ${escapePrintHtml(input.phone)}` : null,
    input.tpn ? `TPN# ${escapePrintHtml(input.tpn)}` : null,
    input.gstTpn ? `GST TPN# ${escapePrintHtml(input.gstTpn)}` : null,
    input.bankAccount
      ? `${escapePrintHtml(input.accountLabel || "A/c#")} ${escapePrintHtml(input.bankAccount)}`
      : null,
    input.email ? escapePrintHtml(input.email) : null,
  ].filter(Boolean);
  const body = `
  <h1>${headerName}</h1>
  ${letterBits.map((b) => `<p class="muted">${b}</p>`).join("")}
  <p class="muted">${escapePrintHtml(input.statusLabel)}${
    input.paperNo ? ` · ${escapePrintHtml(input.paperNo)}` : input.billNo ? ` · ${escapePrintHtml(input.billNo)}` : ""
  }</p>
  ${input.ledgerNo ? `<p class="muted">Ledger ${escapePrintHtml(input.ledgerNo)}</p>` : ""}
  <p class="muted">${headBits.join(" · ")}</p>
  <p class="muted">${escapePrintHtml(input.deptTitle || input.title)}</p>
  <div class="rule"></div>
  <table>
    <thead>
      <tr><th>Item</th><th class="qty">Qty</th><th class="amt">Amt</th></tr>
    </thead>
    <tbody>${lineRows || `<tr><td colspan="3" class="muted">No lines</td></tr>`}</tbody>
  </table>
  <div class="rule"></div>
  <table>
    <tbody>
      <tr><td colspan="2">Net</td><td class="amt">${formatBtn(input.net)}</td></tr>
      <tr><td colspan="2">10% SC</td><td class="amt">${formatBtn(input.sc)}</td></tr>
      ${input.bst > 0 ? `<tr><td colspan="2">GST</td><td class="amt">${formatBtn(input.bst)}</td></tr>` : ""}
      <tr class="total"><td colspan="2">Total</td><td class="amt">${formatBtn(input.total)}</td></tr>
      ${tenderRow}${paidRow}${changeRow}
    </tbody>
  </table>
  <p class="foot">Guest check · Thank you</p>`;

  return slipShell(body, input.paper === "a4" ? "a4" : "thermal");
}

export function buildGuestCheckText(raw: GuestCheckSlipInput): string {
  const input = withHotelLetterhead(raw);
  const lines = input.lines.map((l) => `${l.qty} × ${l.name}  ${formatBtn(l.netUnit * l.qty)}`);
  return [
    input.propertyName?.trim() || "Hotel Restaurant",
    input.statusLabel,
    input.paperNo || input.billNo || "",
    [input.tableLabel, input.roomNumber ? `Rm ${input.roomNumber}` : "", input.guestName ?? ""]
      .filter(Boolean)
      .join(" · "),
    ...lines,
    `Net ${formatBtn(input.net)}`,
    `10% SC ${formatBtn(input.sc)}`,
    input.bst > 0 ? `GST ${formatBtn(input.bst)}` : "",
    `Total ${formatBtn(input.total)}`,
    input.tender ? `Tender ${input.tender}` : "",
    input.changeGiven != null && input.changeGiven > 0 ? `Change ${formatBtn(input.changeGiven)}` : "",
    "Guest check · Thank you",
  ]
    .filter(Boolean)
    .join("\n");
}

export function printGuestCheck(input: GuestCheckSlipInput): void {
  printHtmlDocument(buildGuestCheckHtml(input), input.paperNo || input.billNo || "POS Check");
}
