export type RegCardHotel = {
  name: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
  tpn: string;
  checkInTime: string;
  checkOutTime: string;
};

export type RegCardGuest = { name: string; passportOrCid: string; nationality: string };

export type RegCardInput = {
  hotel: RegCardHotel;
  confirmationNo: string;
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  nationality: string;
  passportOrCid: string;
  roomNumber: string | null;
  roomType: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  mealPlan: string;
  companions: RegCardGuest[];
  agencyName: string | null;
  groupName: string | null;
  guide: string;
  driver: string;
  arrival: string;
  departure: string;
  /** When set, room + meal plan are billed to the agency; guests settle extras. */
  agencyBilled: boolean;
  printedAt: Date;
};

export function regCardPolicies(hotel: Pick<RegCardHotel, "checkInTime" | "checkOutTime">, agencyBilled: boolean): string[] {
  return [
    `Check-in is from ${hotel.checkInTime || "14:00"} and check-out is by ${hotel.checkOutTime || "12:00"}. Early check-in and late check-out are subject to availability and may be charged.`,
    "A valid passport, CID or entry permit must be shown at check-in for every guest, as required by Bhutan immigration and the Department of Tourism.",
    agencyBilled
      ? "Room and meal plan are billed to your tour operator as per voucher. Extras (food & beverage outside the plan, laundry, minibar, phone, spa) are payable by the guest before departure."
      : "All charges are payable in Ngultrum (Nu.) at or before check-out. Rates are subject to 5% GST and applicable service charge.",
    "Cancellations, no-shows and early departures are charged as per the booking or tour-operator agreement.",
    "Valuables should be kept in the room safe or deposited at the front desk. The hotel is not responsible for loss of items left unattended.",
    "Damage to or loss of hotel property will be charged to the guest's folio.",
    "Visitors are welcome in the lobby and restaurant; they may not stay in guest rooms after 22:00 without registering at the front desk.",
    "The hotel may refuse service or ask a guest to leave for unlawful, unsafe or disruptive conduct.",
  ];
}

export const REG_CARD_DOS: readonly string[] = [
  "Keep your room key card with you and return it at check-out.",
  "Lock your door and windows when leaving the room.",
  "Inform the front desk of any allergy, diet or medical need.",
  "Dress modestly and remove hats and shoes where asked when visiting dzongs, temples and monasteries.",
  "Report any fault or emergency to the front desk at once.",
  "Settle personal extras before departure to avoid delays.",
];

export const REG_CARD_DONTS: readonly string[] = [
  "No smoking in rooms or indoor areas — Bhutan's Tobacco Control Act applies; use designated areas only.",
  "No illegal drugs or narcotics on the premises.",
  "No cooking appliances, candles or incense in rooms.",
  "No pets unless agreed in advance with the hotel.",
  "No loud music or noise between 22:00 and 06:00.",
  "Do not remove towels, linen or room items — missing items are charged.",
];

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const blank = "________________________";

function cell(v: string | null | undefined): string {
  const t = (v ?? "").trim();
  return t && t !== "—" ? esc(t) : `<span class="blank">${blank}</span>`;
}

export function renderRegistrationCardHtml(input: RegCardInput): string {
  const h = input.hotel;
  const guests: RegCardGuest[] = [
    { name: input.guestName, passportOrCid: input.passportOrCid, nationality: input.nationality },
    ...input.companions.filter((c) => c.name.trim()),
  ];
  while (guests.length < Math.max(2, input.adults + input.children)) {
    guests.push({ name: "", passportOrCid: "", nationality: "" });
  }
  const contact = [h.address, h.phone, h.email].filter((x) => x.trim()).map(esc).join(" · ");
  const row = (label: string, value: string) => `<tr><th>${esc(label)}</th><td>${value}</td></tr>`;
  const list = (items: readonly string[]) => items.map((i) => `<li>${esc(i)}</li>`).join("");
  const printed = input.printedAt.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<title>Registration card · ${esc(input.confirmationNo)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 11px; margin: 0; }
  header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #111; padding-bottom: 6px; }
  header img { max-height: 48px; max-width: 120px; object-fit: contain; }
  header h1 { margin: 0; font-size: 18px; }
  header p { margin: 2px 0 0; font-size: 10px; }
  .title { display: flex; justify-content: space-between; align-items: baseline; margin: 8px 0 4px; }
  .title h2 { margin: 0; font-size: 14px; text-transform: uppercase; letter-spacing: .04em; }
  .title span { font-family: Consolas, monospace; font-weight: 700; }
  h3 { margin: 10px 0 3px; font-size: 11px; text-transform: uppercase; border-bottom: 1px solid #111; padding-bottom: 2px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; word-wrap: break-word; }
  th { background: #f2f2f2; width: 28%; font-weight: 600; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .guests th { width: auto; }
  .blank { color: #999; }
  ol, ul { margin: 2px 0 0; padding-left: 16px; }
  li { margin: 1px 0; line-height: 1.35; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 18px; }
  .sign div { border-top: 1px solid #111; padding-top: 3px; font-size: 10px; }
  footer { margin-top: 8px; font-size: 9px; color: #555; display: flex; justify-content: space-between; }
  @media print { .noprint { display: none; } }
  .noprint { position: fixed; top: 8px; right: 8px; }
  .noprint button { font-size: 13px; padding: 6px 14px; cursor: pointer; }
</style></head>
<body>
<div class="noprint"><button onclick="window.print()">Print</button></div>
<header>
  ${h.logoUrl.trim() ? `<img src="${esc(h.logoUrl)}" alt="" />` : ""}
  <div><h1>${esc(h.name || "Hotel")}</h1>${contact ? `<p>${contact}</p>` : ""}${h.tpn.trim() ? `<p>TPN ${esc(h.tpn)}</p>` : ""}</div>
</header>
<div class="title"><h2>Guest registration card</h2><span>${esc(input.confirmationNo)}</span></div>

<div class="two">
  <table><tbody>
    ${row("Guest", cell(input.guestName))}
    ${row("Phone", cell(input.guestPhone))}
    ${row("Email", cell(input.guestEmail))}
    ${row("Nationality", cell(input.nationality))}
    ${row("Passport / CID", cell(input.passportOrCid))}
    ${row("Visa / permit no.", cell(""))}
  </tbody></table>
  <table><tbody>
    ${row("Room", cell(input.roomNumber ? `${input.roomNumber} · ${input.roomType}` : input.roomType))}
    ${row("Arrival", cell(`${input.checkIn}${input.arrival ? ` · ${input.arrival}` : ""}`))}
    ${row("Departure", cell(`${input.checkOut}${input.departure ? ` · ${input.departure}` : ""}`))}
    ${row("Nights · pax", esc(`${input.nights}N · ${input.adults} adult${input.adults === 1 ? "" : "s"}${input.children ? ` + ${input.children} child` : ""}`))}
    ${row("Meal plan", cell(input.mealPlan))}
    ${row("Tour operator", cell(input.agencyName ?? "Direct"))}
  </tbody></table>
</div>

${input.groupName || input.guide.trim() || input.driver.trim() ? `<table style="margin-top:6px"><tbody>
  ${row("Group", cell(input.groupName))}
  ${row("Guide", cell(input.guide))}
  ${row("Driver / vehicle", cell(input.driver))}
</tbody></table>` : ""}

<h3>Guests in this room</h3>
<table class="guests"><thead><tr><th style="width:6%">#</th><th>Full name</th><th style="width:28%">Passport / CID</th><th style="width:22%">Nationality</th></tr></thead><tbody>
${guests.map((g, i) => `<tr><td>${i + 1}</td><td>${cell(g.name)}</td><td>${cell(g.passportOrCid)}</td><td>${cell(g.nationality)}</td></tr>`).join("")}
</tbody></table>

<h3>Hotel policy</h3>
<ol>${list(regCardPolicies(h, input.agencyBilled))}</ol>

<div class="two">
  <div><h3>Please do</h3><ul>${list(REG_CARD_DOS)}</ul></div>
  <div><h3>Please do not</h3><ul>${list(REG_CARD_DONTS)}</ul></div>
</div>

<p style="margin:10px 0 0">I confirm the details above are correct and I agree to the hotel policy. I accept responsibility for charges not covered by my tour operator.</p>
<div class="sign"><div>Guest signature &amp; date</div><div>Front desk (name &amp; signature)</div></div>
<footer><span>${esc(h.name)}</span><span>Printed ${esc(printed)}</span></footer>
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 250); });</script>
</body></html>`;
}

/** Opens the card in its own print window. Returns false when the browser blocked the pop-up. */
export function openRegistrationCardPrint(input: RegCardInput): boolean {
  const html = renderRegistrationCardHtml(input);
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return w != null;
}
