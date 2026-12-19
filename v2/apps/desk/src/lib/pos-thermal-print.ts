/**
 * 80mm guest-facing POS slips for Fire / Settle on Windows thermal (WKU/TVS).
 * Uses printHtmlDocument so Chrome does not block about:blank popups.
 */
import { escapePrintHtml, printHtmlDocument } from "./print-html";

export type GuestCheckLine = {
  name: string;
  qty: number;
  netUnit: number;
};

export type GuestCheckSlipInput = {
  /** Property / outlet name printed at the top of the slip (never hardcoded). */
  propertyName?: string | null;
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
};

function formatBtn(n: number): string {
  return `Nu ${Math.round(n).toLocaleString("en-BT")}`;
}

function slipShell(body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>POS Slip</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 80mm;
    max-width: 80mm;
    margin: 0 auto;
    padding: 3mm 3mm 6mm;
    font: 12px/1.35 ui-monospace, "Cascadia Mono", Consolas, monospace;
    color: #111;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  h1 { font-size: 14px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; }
  .muted { color: #444; font-size: 11px; }
  .rule { border-top: 1px dashed #111; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 2px 0; vertical-align: top; }
  td.amt, th.amt { text-align: right; white-space: nowrap; }
  td.qty { width: 2.2em; text-align: center; }
  .total td { font-weight: 800; padding-top: 4px; }
  .foot { margin-top: 8px; font-size: 10px; color: #333; }
</style>
</head>
<body>${body}</body>
</html>`;
}

export function buildGuestCheckHtml(input: GuestCheckSlipInput): string {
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
  const body = `
  <h1>${headerName}</h1>
  <p class="muted">${escapePrintHtml(input.statusLabel)}${
    input.billNo ? ` · ${escapePrintHtml(input.billNo)}` : ""
  }</p>
  <p class="muted">${headBits.join(" · ")}</p>
  <p class="muted">${escapePrintHtml(input.title)}</p>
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

  return slipShell(body);
}

export function printGuestCheck(input: GuestCheckSlipInput): void {
  printHtmlDocument(buildGuestCheckHtml(input), input.billNo || "POS Check");
}
