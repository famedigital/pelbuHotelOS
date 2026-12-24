/** A4 money receipt / payment voucher for Bills Receivable & Payable. */

import { amountInWordsNu } from "./amount-in-words";
import {
  PUNATSHANGCHU_STATIONERY,
  formatPunaInvoiceDate,
  isPunatshangchuCottagesPaper,
} from "./punatshangchu-invoice";

export type MoneyReceiptHotel = {
  slug: string;
  name: string;
  dzongkhag: string;
  address: string;
  phone: string;
  email: string;
  tpn: string;
  tradeLicense: string;
  logoUrl: string;
  bankName: string;
  bankAccount: string;
  mbobAccount: string;
  preparedBy: string;
  invoiceFooter: string;
};

export type MoneyReceiptLine = {
  refNo: string;
  amount: number;
};

export type MoneyReceiptInput = {
  hotel: MoneyReceiptHotel;
  side: "receivable" | "payable";
  voucherNo: string;
  date: string;
  partyName: string;
  partyPhone?: string | null;
  paid: number;
  tds: number;
  mop: string;
  reference: string | null;
  notes?: string | null;
  applied: MoneyReceiptLine[];
  onAccount: number;
  printedAt: Date;
  /** Skip auto print so a preview window can be inspected. */
  autoPrint?: boolean;
};

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtNu(n: number): string {
  return (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmtDate(iso: string): string {
  return formatPunaInvoiceDate(iso);
}

function absAsset(src: string): string {
  const t = src.trim();
  if (!t) return "";
  if (/^(https?:|data:|blob:)/i.test(t)) return t;
  if (t.startsWith("/") && typeof window !== "undefined") return `${window.location.origin}${t}`;
  return t;
}

function dash(v: string | null | undefined): string {
  const t = (v ?? "").trim();
  return t ? esc(t) : "—";
}

function staffName(hotel: MoneyReceiptHotel): string {
  return hotel.preparedBy.trim() || "Front desk";
}

export function moneyReceiptVoucherNo(side: "receivable" | "payable", voucherId: string): string {
  const tail = voucherId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase() || "000000";
  return side === "payable" ? `VCH-${tail}` : `RCPT-${tail}`;
}

function lineRows(applied: MoneyReceiptLine[], onAccount: number, receipt: boolean): string {
  const rows =
    applied.length > 0
      ? applied
          .map(
            (a, i) =>
              `<tr><td class="c">${i + 1}</td><td>${esc(a.refNo)}</td><td class="r">${fmtNu(a.amount)}</td></tr>`,
          )
          .join("")
      : `<tr><td class="c">—</td><td>No bill allocation</td><td class="r">${fmtNu(0)}</td></tr>`;
  const onAccountRow =
    onAccount > 0.005
      ? `<tr><td class="c">${applied.length + 1}</td><td>Kept on account</td><td class="r">${fmtNu(onAccount)}</td></tr>`
      : "";
  return rows + onAccountRow;
}

function printChrome(autoPrint: boolean): string {
  const script = autoPrint
    ? `<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 250); });</script>`
    : "";
  return `<div class="noprint"><button type="button" onclick="window.print()">Print</button></div>${script}`;
}

function sharedCss(puna: boolean): string {
  const font = puna ? `"Times New Roman", Times, serif` : `Georgia, "Times New Roman", Times, serif`;
  return `
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #cfcfcf; }
  body { font-family: ${font}; color: #000; font-size: 13px; }
  .sheet {
    width: 210mm; max-width: 100%; min-height: 297mm; margin: 16px auto; padding: 10mm 14mm;
    background: #fff; display: flex; flex-direction: column;
  }
  header { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
  .brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .brand img { width: 78px; height: 78px; object-fit: contain; flex-shrink: 0; }
  .hotel { margin: 0; font-size: 26px; font-weight: 700; line-height: 1; }
  .locality { margin: 4px 0 0; font-size: 18px; line-height: 1; }
  .letter { font-size: 12.5px; line-height: 1.35; font-weight: 600; text-align: right; flex-shrink: 0; }
  .letter p { margin: 0; }
  h1 {
    margin: 20px 0 0; text-align: center; font-size: 20px; letter-spacing: 0.04em;
    text-decoration: underline; text-underline-offset: 4px;
  }
  .docmeta { margin-top: 16px; display: flex; justify-content: space-between; font-size: 13.5px; }
  .docmeta p { margin: 0; }
  .party { margin-top: 16px; font-size: 13.5px; line-height: 1.4; }
  .party p { margin: 0; }
  table.lines { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12.5px; }
  table.lines th, table.lines td { border: 1px solid #000; padding: 5px 7px; }
  table.lines th { text-align: center; font-weight: 700; }
  .c { width: 36px; text-align: center; }
  .r { text-align: right; font-variant-numeric: tabular-nums; }
  tfoot td { font-weight: 700; }
  .words { margin-top: 12px; font-size: 13.5px; line-height: 1.4; }
  .being { margin-top: 14px; font-size: 13.5px; line-height: 1.45; font-weight: 600; }
  .thanks { margin-top: 14px; font-size: 13.5px; line-height: 1.4; font-weight: 600; }
  footer { margin-top: auto; display: grid; grid-template-columns: 1.15fr 0.9fr 1fr; gap: 12px; align-items: end; padding-top: 28px; font-size: 12.5px; }
  footer p { margin: 2px 0 0; }
  .sign-line { border-top: 1px solid #000; margin-top: 48px; padding-top: 6px; text-align: center; }
  .seal-wrap { position: relative; width: 148px; margin: 0 auto; }
  .seal-wrap img { height: 132px; display: block; margin: 0 auto; }
  .stamp img { height: 72px; display: block; object-fit: contain; object-position: left; }
  .prep-sign img { height: 40px; display: block; margin-top: 4px; object-fit: contain; object-position: left; }
  .printed { margin-top: 14px; display: flex; justify-content: space-between; font-size: 10.5px; color: #333; }
  .noprint { position: sticky; top: 0; z-index: 2; display: flex; justify-content: flex-end; padding: 8px 12px; background: #cfcfcf; }
  .noprint button { font-size: 13px; padding: 6px 14px; cursor: pointer; }
  @media screen and (max-width: 820px) {
    html, body { background: #fff; }
    .noprint { background: #fff; }
    .sheet { width: 100%; min-height: 0; margin: 0; padding: 16px 14px 24px; }
    header { flex-wrap: wrap; }
    .letter { text-align: left; }
    .hotel { font-size: 22px; }
    footer { grid-template-columns: 1fr; gap: 18px; }
    .sign-line { margin-top: 28px; }
  }
  @media print {
    html, body { background: #fff; }
    .sheet { margin: 0; width: auto; max-width: none; min-height: 0; padding: 0; }
    .noprint { display: none; }
    body { padding: 0; }
  }
`;
}

function punaLetterhead(hotel: MoneyReceiptHotel): string {
  const logo = absAsset(PUNATSHANGCHU_STATIONERY.logoSrc || hotel.logoUrl);
  return `<header>
    <div class="brand">
      ${logo ? `<img src="${esc(logo)}" alt="" />` : ""}
      <div>
        <p class="hotel">${esc(PUNATSHANGCHU_STATIONERY.hotelName)}</p>
        <p class="locality">${esc(PUNATSHANGCHU_STATIONERY.locality)}</p>
      </div>
    </div>
    <div class="letter">
      <p>Contact: ${esc(PUNATSHANGCHU_STATIONERY.contact)}</p>
      <p>TPN# ${esc(PUNATSHANGCHU_STATIONERY.tpn)}</p>
      <p>GST TPN# ${esc(PUNATSHANGCHU_STATIONERY.gstTpn)}</p>
      <p>License# ${esc(PUNATSHANGCHU_STATIONERY.license)}</p>
      <p>BoB A/c# ${esc(PUNATSHANGCHU_STATIONERY.bobAccount)}</p>
      <p style="font-weight:500">${esc(PUNATSHANGCHU_STATIONERY.email)}</p>
    </div>
  </header>`;
}

function genericLetterhead(hotel: MoneyReceiptHotel): string {
  const logo = absAsset(hotel.logoUrl);
  const locality = hotel.dzongkhag.trim() ? `${hotel.dzongkhag.trim()}:Bhutan` : "Bhutan";
  const lines = [
    hotel.phone.trim() ? `Contact: ${hotel.phone.trim()}` : "",
    hotel.tpn.trim() ? `TPN# ${hotel.tpn.trim()}` : "",
    hotel.tradeLicense.trim() ? `License# ${hotel.tradeLicense.trim()}` : "",
    hotel.bankAccount.trim()
      ? `${hotel.bankName.trim() || "Bank"} A/c# ${hotel.bankAccount.trim()}`
      : "",
    hotel.mbobAccount.trim() ? `mBoB# ${hotel.mbobAccount.trim()}` : "",
    hotel.email.trim(),
    hotel.address.trim(),
  ].filter(Boolean);
  return `<header>
    <div class="brand">
      ${logo ? `<img src="${esc(logo)}" alt="" />` : ""}
      <div>
        <p class="hotel">${esc(hotel.name.trim() || "Hotel")}</p>
        <p class="locality">${esc(locality)}</p>
      </div>
    </div>
    <div class="letter">
      ${lines.map((l) => `<p>${esc(l)}</p>`).join("")}
    </div>
  </header>`;
}

function footerBlock(input: MoneyReceiptInput, puna: boolean): string {
  const staff = esc(staffName(input.hotel));
  const receipt = input.side === "receivable";
  const guestLabel = receipt ? "Payer's signature" : "Payee's signature";
  const hotelName = puna ? PUNATSHANGCHU_STATIONERY.hotelName : input.hotel.name.trim() || "Hotel";
  if (puna) {
    return `<footer>
      <div>
        <div class="stamp"><img src="${esc(absAsset(PUNATSHANGCHU_STATIONERY.managerStampSrc))}" alt="Manager stamp and signature" /></div>
        <div class="prep-sign"><img src="${esc(absAsset(PUNATSHANGCHU_STATIONERY.preparedSignSrc))}" alt="" /></div>
        <p>Prepared By: ${staff}</p>
        <p>Printed By: ${staff}</p>
      </div>
      <div class="sign-line">${guestLabel}</div>
      <div style="text-align:center">
        <div class="seal-wrap"><img src="${esc(absAsset(PUNATSHANGCHU_STATIONERY.companySealSrc))}" alt="Company seal and authorized signature" /></div>
        <p style="font-weight:700">Authorized signature</p>
        <p style="font-weight:700">${esc(hotelName)}</p>
      </div>
    </footer>`;
  }
  return `<footer>
    <div>
      <p>Prepared By: ${staff}</p>
      <p>Printed By: ${staff}</p>
      <div class="sign-line">Prepared by</div>
    </div>
    <div class="sign-line">${guestLabel}</div>
    <div>
      <div class="sign-line">Authorized signature<br />For, ${esc(hotelName)}</div>
    </div>
  </footer>`;
}

export function renderMoneyReceiptHtml(input: MoneyReceiptInput): string {
  const receipt = input.side === "receivable";
  const puna = isPunatshangchuCottagesPaper({ slug: input.hotel.slug, name: input.hotel.name });
  const title = receipt ? "MONEY RECEIPT" : "PAYMENT VOUCHER";
  const paid = round2(input.paid);
  const tds = round2(Math.max(0, input.tds));
  const gross = round2(paid + tds);
  const appliedTotal = round2(input.applied.reduce((s, a) => s + round2(a.amount), 0));
  const onAccount = round2(Math.max(0, input.onAccount));
  const total = round2(appliedTotal + onAccount) || (receipt ? gross : paid);
  const words = amountInWordsNu(receipt ? gross : paid);
  const hotelName = puna ? PUNATSHANGCHU_STATIONERY.hotelName : input.hotel.name.trim() || "Hotel";
  const printed = input.printedAt.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const partyLabel = receipt ? "Received from:" : "Paid to:";
  const amountLabel = receipt ? "Amount received" : "Amount paid";
  const being = receipt
    ? `Received with thanks from <b>${esc(input.partyName)}</b> the sum of <b>Nu ${fmtNu(gross)}</b> (${esc(words)}).`
    : `Paid to <b>${esc(input.partyName)}</b> the sum of <b>Nu ${fmtNu(paid)}</b> (${esc(words)}).`;
  const thanks = input.hotel.invoiceFooter.trim()
    ? esc(input.hotel.invoiceFooter.trim())
    : "Thank you for doing business with us!!! Visit us again!";
  const phone = input.partyPhone?.trim() ? ` Contact: ${esc(input.partyPhone.trim())}` : "";
  const mode = `${dash(input.mop)}${input.reference?.trim() ? ` · Ref ${esc(input.reference.trim())}` : ""}`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<title>${esc(title)} · ${esc(input.voucherNo)}</title>
<style>${sharedCss(puna)}</style></head>
<body>
${printChrome(input.autoPrint !== false)}
<article class="sheet">
  ${puna ? punaLetterhead(input.hotel) : genericLetterhead(input.hotel)}
  <h1>${title}</h1>
  <div class="docmeta">
    <div>
      <p><strong>No:</strong> ${esc(input.voucherNo)}</p>
    </div>
    <p><strong>Date:</strong> ${esc(fmtDate(input.date))}</p>
  </div>
  <div class="party">
    <p><strong>${partyLabel}</strong></p>
    <p>${esc(input.partyName)},${phone}</p>
    <p><strong>Mode of payment:</strong> ${mode}</p>
    ${tds > 0.005 ? `<p><strong>TDS withheld:</strong> Nu ${fmtNu(tds)} · cash / bank received Nu ${fmtNu(paid)}</p>` : ""}
    ${input.notes?.trim() ? `<p><strong>Notes:</strong> ${esc(input.notes.trim())}</p>` : ""}
  </div>
  <table class="lines">
    <thead><tr><th class="c">#</th><th>${receipt ? "Applied to bill" : "Paid against bill"}</th><th class="r">Amount (Nu)</th></tr></thead>
    <tbody>${lineRows(input.applied, onAccount, receipt)}</tbody>
    <tfoot>
      <tr><td></td><td>${amountLabel}</td><td class="r">${fmtNu(receipt ? gross : paid)}</td></tr>
    </tfoot>
  </table>
  <p class="words"><strong>Amount in words:</strong> ${esc(words)}</p>
  <p class="being">${being}</p>
  <div class="thanks">
    <p>${thanks}</p>
    <p>Warm regards!</p>
  </div>
  ${footerBlock(input, puna)}
  <div class="printed"><span>${esc(hotelName)} · ${esc(input.voucherNo)}</span><span>Printed ${esc(printed)}</span></div>
</article>
</body></html>`;
}

export function moneyReceiptFileName(voucherNo: string): string {
  const safe = voucherNo.trim().replace(/[^\w.-]+/g, "_") || "money-receipt";
  return `${safe}.html`;
}

export function downloadMoneyReceipt(input: MoneyReceiptInput): void {
  const html = renderMoneyReceiptHtml({ ...input, autoPrint: false });
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = moneyReceiptFileName(input.voucherNo);
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

export function openMoneyReceiptPrint(input: MoneyReceiptInput): boolean {
  const html = renderMoneyReceiptHtml(input);
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return w != null;
}
