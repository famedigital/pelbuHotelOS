/** Trip document packs — guest / voucher / ops / field / receipt (Touritinerary DNA). */

export type DocPack = "guest" | "voucher" | "ops" | "field" | "receipt" | "itinerary";

export type ItineraryDocInput = {
  code: string;
  clientName: string;
  startDate: string;
  endDate: string;
  days: { dayIndex: number; date: string; title: string; narrative: string }[];
};

export type GuestLetterInput = {
  code: string;
  clientName: string;
  startDate: string;
  endDate: string;
  paxAdults: number;
  paxChildren: number;
  vehicleLabel?: string | null;
  entryGateway?: string | null;
  landSellChh?: number | null;
  sdfSellChh?: number | null;
  agencyName?: string | null;
  days: Array<{
    dayIndex: number;
    date: string;
    title: string;
    narrative: string;
    move?: string;
    sights?: string[];
    overnightDzongkhag?: string | null;
  }>;
  stays: Array<{
    propertyName: string;
    checkIn: string;
    checkOut: string;
    mealPlan: string;
    dzongkhag?: string | null;
    source?: string;
  }>;
  includes?: string[];
  excludes?: string[];
};

export type VoucherDocInput = {
  tripCode: string;
  clientName: string;
  propertyName: string;
  checkIn: string;
  checkOut: string;
  mealPlan: string;
  roomsCount: number;
  roomTypeName: string;
  confirmationNo?: string | null;
  roomNumbers?: string[];
  source: string;
  holdStatus: string;
  /** Guest voucher never shows net rates; ops may. */
  showRates?: boolean;
  nightlyNetChh?: number | null;
};

export type FieldPackInput = {
  tripCode: string;
  clientName: string;
  startDate: string;
  endDate: string;
  guideName?: string | null;
  guidePhone?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  vehiclePlate?: string | null;
  days: Array<{
    dayIndex: number;
    date: string;
    title: string;
    narrative: string;
    overnightDzongkhag?: string | null;
  }>;
  stays: Array<{
    propertyName: string;
    checkIn: string;
    checkOut: string;
    mealPlan: string;
    confirmationNo?: string | null;
  }>;
};

export type ReceiptPackInput = {
  tripCode: string;
  clientName: string;
  landSellChh: number;
  sdfSellChh: number;
  paidChh?: number;
  currencyNote?: string;
};

export type OpsPackInput = GuestLetterInput & {
  staff?: {
    guideName?: string | null;
    guidePhone?: string | null;
    driverName?: string | null;
    driverPhone?: string | null;
    vehiclePlate?: string | null;
  };
  staysDetailed: Array<VoucherDocInput>;
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatChh(chh: number): string {
  const nu = (chh / 100).toFixed(2);
  return `Nu ${nu}`;
}

const A4_CSS = `
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
body { font-family: Georgia, 'Times New Roman', serif; color: #1a1a1a; margin: 0; line-height: 1.45; }
h1 { font-size: 1.55rem; margin: 0 0 0.35rem; letter-spacing: 0.02em; }
h2 { font-size: 1.1rem; margin: 1.4rem 0 0.5rem; border-bottom: 1px solid #1a1a1a; padding-bottom: 0.25rem; }
h3 { font-size: 0.95rem; margin: 1rem 0 0.35rem; }
p, li { font-size: 0.92rem; }
.eyebrow { text-transform: uppercase; letter-spacing: 0.14em; font-size: 0.7rem; color: #555; }
.meta { color: #444; font-size: 0.88rem; }
.price-table { width: 100%; border-collapse: collapse; margin: 0.75rem 0 1rem; }
.price-table th, .price-table td { border: 1px solid #ccc; padding: 0.45rem 0.6rem; text-align: left; }
.price-table th { background: #f4f1ea; }
.day { page-break-inside: avoid; margin-bottom: 1.1rem; }
.day-meta { font-size: 0.82rem; color: #555; margin: 0.2rem 0 0.4rem; }
.hotel-block { border: 1px solid #ddd; padding: 0.75rem; margin: 0.5rem 0; page-break-inside: avoid; }
.badge { display: inline-block; font-size: 0.68rem; letter-spacing: 0.08em; text-transform: uppercase; border: 1px solid #888; padding: 0.1rem 0.4rem; }
.badge-ext { border-color: #a16207; color: #a16207; }
.voucher { border: 2px solid #1a1a1a; padding: 1.25rem; max-width: 640px; margin: 0 auto; }
.voucher h1 { font-size: 1.25rem; text-align: center; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem 1rem; }
.muted { color: #666; font-size: 0.8rem; }
footer { margin-top: 2rem; font-size: 0.75rem; color: #666; border-top: 1px solid #ddd; padding-top: 0.5rem; }
@media print { .no-print { display: none; } }
`;

function shell(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>${A4_CSS}</style></head><body>
${body}
</body></html>`;
}

/** Legacy thin itinerary — kept for callers; prefer buildGuestLetterHtml. */
export function buildItineraryHtml(input: ItineraryDocInput): string {
  return buildGuestLetterHtml({
    ...input,
    paxAdults: 1,
    paxChildren: 0,
    stays: [],
  });
}

export function buildGuestLetterHtml(input: GuestLetterInput): string {
  const agency = input.agencyName?.trim() || "Your travel partner";
  const pax =
    input.paxChildren > 0
      ? `${input.paxAdults} adults · ${input.paxChildren} children`
      : `${input.paxAdults} adult${input.paxAdults === 1 ? "" : "s"}`;

  const land =
    input.landSellChh == null ? null : formatChh(input.landSellChh);
  const sdf = input.sdfSellChh == null ? null : formatChh(input.sdfSellChh);
  const total =
    input.landSellChh != null && input.sdfSellChh != null
      ? formatChh(input.landSellChh + input.sdfSellChh)
      : null;

  const priceBlock =
    land && sdf
      ? `<h2>Your quote</h2>
<table class="price-table"><thead><tr><th>Line</th><th>Amount</th></tr></thead>
<tbody>
<tr><td>Land package</td><td>${escapeHtml(land)}</td></tr>
<tr><td>SDF</td><td>${escapeHtml(sdf)}</td></tr>
<tr><td><strong>Total</strong></td><td><strong>${escapeHtml(total ?? "")}</strong></td></tr>
</tbody></table>
<p class="muted">Flights into Paro stay outside this figure. Fares change daily — confirm with Drukair / Bhutan Airlines before ticketing.</p>`
      : "";

  const hotels = input.stays
    .map((s) => {
      const ext =
        s.source && s.source !== "innora"
          ? ` <span class="badge badge-ext">External · no live inventory</span>`
          : "";
      return `<div class="hotel-block"><strong>${escapeHtml(s.propertyName)}</strong>${ext}
<p class="meta">${escapeHtml(s.checkIn)} → ${escapeHtml(s.checkOut)} · ${escapeHtml(s.mealPlan)}${
        s.dzongkhag ? ` · ${escapeHtml(s.dzongkhag)}` : ""
      }</p>
<p class="muted">Hotel names on the guest letter — room numbers appear only on ops vouchers after confirmation.</p>
</div>`;
    })
    .join("\n");

  const days = input.days
    .map((d) => {
      const move = d.move || d.title;
      const sights =
        d.sights && d.sights.length
          ? `<p class="day-meta">Sights: ${escapeHtml(d.sights.join(", "))}</p>`
          : "";
      const overnight = d.overnightDzongkhag
        ? `<p class="day-meta">Overnight: ${escapeHtml(d.overnightDzongkhag)}</p>`
        : "";
      return `<section class="day"><h3>Day ${d.dayIndex + 1} · ${escapeHtml(d.date)} — ${escapeHtml(move)}</h3>
${sights}${overnight}
<p>${escapeHtml(d.narrative || "—")}</p></section>`;
    })
    .join("\n");

  const includes = (input.includes ?? [
    "Private vehicle with driver as per itinerary",
    "Licensed guide on touring days",
    "Hotels with breakfast and dinner (MAP) where stated",
    "SDF as quoted",
  ])
    .map((x) => `<li>${escapeHtml(x)}</li>`)
    .join("");

  const excludes = (input.excludes ?? [
    "International and domestic flights",
    "Lunch (unless noted)",
    "Personal expenses and tips",
    "Travel insurance",
  ])
    .map((x) => `<li>${escapeHtml(x)}</li>`)
    .join("");

  const body = `
<p class="eyebrow">${escapeHtml(agency)}</p>
<h1>${escapeHtml(input.code)} · ${escapeHtml(input.clientName)}</h1>
<p class="meta">${escapeHtml(input.startDate)} → ${escapeHtml(input.endDate)} · ${escapeHtml(pax)}
${input.vehicleLabel ? ` · ${escapeHtml(input.vehicleLabel)}` : ""}
${input.entryGateway ? ` · Entry ${escapeHtml(input.entryGateway)}` : ""}</p>

<h2>Welcome</h2>
<p>Dear ${escapeHtml(input.clientName)},</p>
<p>Thank you for choosing us for your journey through Bhutan. This letter holds your route, land and SDF package, suggested houses, and day-by-day plan. Hotel names stay provisional until you confirm each overnight.</p>

${priceBlock}

${hotels ? `<h2>Suggested stays</h2>${hotels}` : ""}

<h2>Day by day</h2>
${days}

<h2>Included</h2>
<ul>${includes}</ul>
<h2>Not included</h2>
<ul>${excludes}</ul>

<footer>Generated for ${escapeHtml(input.code)} · Guest letter — no room numbers · Print to PDF (A4)</footer>`;

  return shell(`${input.code} guest letter`, body);
}

export function buildHotelVoucherHtml(input: VoucherDocInput): string {
  const rooms =
    input.roomNumbers && input.roomNumbers.length
      ? input.roomNumbers.join(", ")
      : "TBD — assign at property";
  const conf = input.confirmationNo?.trim() || "Pending";
  const ext =
    input.source !== "innora"
      ? `<p class="badge badge-ext">External hotel · no Innora inventory</p>`
      : `<p class="badge">Innora · ${escapeHtml(input.holdStatus)}</p>`;

  const rates =
    input.showRates && input.nightlyNetChh != null
      ? `<p><strong>Nightly net:</strong> ${escapeHtml(formatChh(input.nightlyNetChh))}</p>`
      : "";

  const body = `
<article class="voucher">
<p class="eyebrow">Hotel voucher</p>
<h1>${escapeHtml(input.propertyName)}</h1>
${ext}
<div class="grid2" style="margin-top:1rem">
<p><strong>Guest</strong><br/>${escapeHtml(input.clientName)}</p>
<p><strong>Trip</strong><br/>${escapeHtml(input.tripCode)}</p>
<p><strong>Check-in</strong><br/>${escapeHtml(input.checkIn)}</p>
<p><strong>Check-out</strong><br/>${escapeHtml(input.checkOut)}</p>
<p><strong>Meal plan</strong><br/>${escapeHtml(input.mealPlan)}</p>
<p><strong>Rooms</strong><br/>${input.roomsCount} × ${escapeHtml(input.roomTypeName)}</p>
<p><strong>Confirmation</strong><br/>${escapeHtml(conf)}</p>
<p><strong>Room no.</strong><br/>${escapeHtml(rooms)}</p>
</div>
${rates}
<p class="muted" style="margin-top:1rem">Present this voucher at the front desk. Rates on guest-facing copies are omitted unless ops print is selected.</p>
</article>`;

  return shell(`${input.tripCode} voucher · ${input.propertyName}`, body);
}

export function buildFieldPackHtml(input: FieldPackInput): string {
  const crew = [
    input.guideName
      ? `Guide: ${input.guideName}${input.guidePhone ? ` · ${input.guidePhone}` : ""}`
      : null,
    input.driverName
      ? `Driver: ${input.driverName}${input.driverPhone ? ` · ${input.driverPhone}` : ""}`
      : null,
    input.vehiclePlate ? `Vehicle: ${input.vehiclePlate}` : null,
  ]
    .filter(Boolean)
    .map((x) => `<li>${escapeHtml(x!)}</li>`)
    .join("");

  const days = input.days
    .map(
      (d) =>
        `<section class="day"><h3>Day ${d.dayIndex + 1} · ${escapeHtml(d.date)} — ${escapeHtml(d.title)}</h3>
<p class="day-meta">${d.overnightDzongkhag ? `Overnight ${escapeHtml(d.overnightDzongkhag)}` : ""}</p>
<p>${escapeHtml(d.narrative || "—")}</p></section>`,
    )
    .join("\n");

  const stays = input.stays
    .map(
      (s) =>
        `<li><strong>${escapeHtml(s.propertyName)}</strong> · ${escapeHtml(s.checkIn)}→${escapeHtml(s.checkOut)} · ${escapeHtml(s.mealPlan)}${
          s.confirmationNo ? ` · ${escapeHtml(s.confirmationNo)}` : ""
        }</li>`,
    )
    .join("");

  const body = `
<p class="eyebrow">Field pack · guide &amp; driver</p>
<h1>${escapeHtml(input.tripCode)} · ${escapeHtml(input.clientName)}</h1>
<p class="meta">${escapeHtml(input.startDate)} → ${escapeHtml(input.endDate)}</p>
<p class="muted"><strong>No rates on this pack.</strong> Run sheet only.</p>
${crew ? `<h2>Crew</h2><ul>${crew}</ul>` : ""}
<h2>Overnights</h2>
<ul>${stays || "<li>None assigned</li>"}</ul>
<h2>Day run sheet</h2>
${days}
<footer>Field pack — rates omitted by design</footer>`;

  return shell(`${input.tripCode} field pack`, body);
}

export function buildReceiptPackHtml(input: ReceiptPackInput): string {
  const paid = input.paidChh ?? 0;
  const total = input.landSellChh + input.sdfSellChh;
  const balance = total - paid;
  const body = `
<p class="eyebrow">Receipt</p>
<h1>${escapeHtml(input.tripCode)} · ${escapeHtml(input.clientName)}</h1>
<table class="price-table"><thead><tr><th>Line</th><th>Amount</th></tr></thead>
<tbody>
<tr><td>Land</td><td>${escapeHtml(formatChh(input.landSellChh))}</td></tr>
<tr><td>SDF</td><td>${escapeHtml(formatChh(input.sdfSellChh))}</td></tr>
<tr><td>Total</td><td>${escapeHtml(formatChh(total))}</td></tr>
<tr><td>Paid</td><td>${escapeHtml(formatChh(paid))}</td></tr>
<tr><td><strong>Balance</strong></td><td><strong>${escapeHtml(formatChh(balance))}</strong></td></tr>
</tbody></table>
<p class="muted">${escapeHtml(input.currencyNote ?? "Amounts in Ngultrum (chhetrum ledger ÷ 100).")}</p>`;
  return shell(`${input.tripCode} receipt`, body);
}

export function buildOpsPackHtml(input: OpsPackInput): string {
  const guest = buildGuestLetterHtml(input);
  const vouchers = input.staysDetailed
    .map((s) => buildHotelVoucherHtml({ ...s, showRates: true }))
    .join("\n<hr/>\n");
  const staff = input.staff
    ? `<h2>Ops crew</h2><ul>
<li>Guide: ${escapeHtml(input.staff.guideName ?? "—")} ${escapeHtml(input.staff.guidePhone ?? "")}</li>
<li>Driver: ${escapeHtml(input.staff.driverName ?? "—")} ${escapeHtml(input.staff.driverPhone ?? "")}</li>
<li>Vehicle: ${escapeHtml(input.staff.vehiclePlate ?? "—")}</li>
</ul>`
    : "";

  // Extract body from guest shell and wrap with ops header + vouchers
  const guestBody = guest.replace(/^[\s\S]*<body>/i, "").replace(/<\/body>[\s\S]*$/i, "");
  const body = `
<p class="eyebrow">Ops pack</p>
${staff}
${guestBody}
<h2>Hotel vouchers</h2>
${vouchers || "<p>No stays</p>"}
<footer>Ops pack — includes rates and room confirmation fields</footer>`;
  return shell(`${input.code} ops pack`, body);
}
