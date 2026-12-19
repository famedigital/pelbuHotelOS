/** Restaurant QR table standee print HTML — Gokora hospitality parity. */

export type StandeeShop = {
  shopName: string;
  address?: string;
  mobile?: string;
  wifiSsid?: string;
  wifiPassword?: string;
};

export type StandeeTable = {
  name: string;
  token: string;
  guestUrl: string;
};

export const STANDEE_MENU_CTA = "Scan for MENU to place order";

export function tableBadge(name: string): string {
  const n = String(name).trim();
  if (/^counter$/i.test(n)) return "COUNTER";
  if (/^t-?(\d+)$/i.test(n)) {
    const m = n.match(/^t-?(\d+)$/i);
    return `TABLE ${String(m?.[1] ?? n).padStart(2, "0")}`;
  }
  return n.toUpperCase();
}

export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function standeeShopDisplayName(shopName: string | undefined | null): string {
  const raw = String(shopName || "").trim() || "Restaurant";
  return raw.toUpperCase();
}

export function formatShopPhone(mobile: string | undefined | null): string {
  const raw = String(mobile || "").replace(/[^\d+]/g, "").trim();
  if (!raw) return "";
  const m = raw.match(/^\+?975(\d{2})(\d{3})(\d{3})$/);
  if (m) return `+975 ${m[1]} ${m[2]} ${m[3]}`;
  if (raw.startsWith("+")) return raw;
  return raw;
}

export function qrImageUrl(guestUrl: string, size = 320): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=12&ecc=H&data=${encodeURIComponent(guestUrl)}`;
}

function chefHatSvg(sizePx: number): string {
  const s = Math.max(24, Math.floor(sizePx));
  return `<svg class="chef" width="${s}" height="${s}" viewBox="0 0 64 64" aria-hidden="true">
  <circle cx="32" cy="32" r="30" fill="#0f3d2e"/>
  <path fill="#f7f4ef" d="M18 40.5c0-1.2.4-2.3 1.1-3.2C16.8 35.8 15 32.9 15 29.5c0-5.1 4-9.2 9-9.6C25.4 15.5 29.3 13 34 13c5.4 0 9.9 3.3 11.7 8 4.5.8 7.8 4.7 7.8 9.4 0 3.1-1.5 5.8-3.8 7.5.6.9 1 2 1 3.1v2.2H18v-2.7z"/>
  <rect x="20" y="42" width="24" height="7" rx="1.5" fill="#e8b86d"/>
</svg>`;
}

function standeeCardInnerHtml(input: {
  shop: StandeeShop;
  table: StandeeTable;
  qrUrl: string;
  qrPx: number;
}): string {
  const { shop, table, qrUrl, qrPx } = input;
  const badge = escapeHtml(tableBadge(table.name));
  const display = escapeHtml(standeeShopDisplayName(shop.shopName));
  const phone = formatShopPhone(shop.mobile);
  const phoneHtml = phone
    ? `<p class="phone">${escapeHtml(phone)}</p>`
    : "";
  return `<div class="card">
  ${chefHatSvg(40)}
  <p class="brand">Guest dining</p>
  <h1 class="shop">${display}</h1>
  ${phoneHtml}
  <span class="badge">${badge}</span>
  <div class="qr-frame"><img class="qr" src="${escapeHtml(qrUrl)}" width="${qrPx}" height="${qrPx}" alt="QR ${badge}"/></div>
  <p class="cta">${escapeHtml(STANDEE_MENU_CTA)}</p>
  <ol class="howto">
    <li>Open Camera on your phone</li>
    <li>Point at this QR</li>
    <li>Browse MENU &amp; place order</li>
  </ol>
</div>`;
}

const STANDEE_CSS = `
@page { size: A4; margin: 10mm; }
body { margin: 0; font-family: Georgia, "Times New Roman", serif; background: #fff; color: #0f3d2e; }
.grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12mm; }
.card {
  break-inside: avoid; border: 2.5px solid #0f3d2e; border-radius: 12px;
  padding: 10mm 8mm; text-align: center;
  background: radial-gradient(120% 60% at 50% 0%, #efe8dc 0%, #f7f4ef 42%, #fff 42%);
  box-shadow: inset 0 0 0 1.5px rgba(232,184,109,0.45);
}
.brand { margin: 4px 0 0; font-size: 9px; font-weight: 700; letter-spacing: 0.2em; text-transform: uppercase; color: #c45c26; }
.shop { margin: 4px 0; font-size: 18px; font-weight: 900; letter-spacing: 0.06em; }
.phone { margin: 0; font-family: ui-monospace, monospace; font-size: 11px; }
.badge {
  display: inline-block; margin-top: 8px; padding: 4px 12px; border-radius: 999px;
  background: #0f3d2e; color: #fff; font-size: 11px; font-weight: 800; letter-spacing: 0.14em;
}
.qr-frame { margin: 10px auto 0; display: inline-block; padding: 6px; background: #fff;
  box-shadow: 0 0 0 2px #fff, 0 0 0 3.5px #e8b86d; border: 1px solid #0f3d2e; border-radius: 8px; }
.qr { display: block; }
.cta { margin: 10px 0 6px; font-size: 13px; font-weight: 900; }
.howto { margin: 0; padding: 0; list-style: none; font-size: 10px; text-align: left; max-width: 180px; margin-inline: auto; }
.howto li { margin: 2px 0; }
`;

export function buildStandeeCardsHtml(input: {
  shop: StandeeShop;
  tables: StandeeTable[];
}): string {
  const cards = input.tables
    .map((t) =>
      standeeCardInnerHtml({
        shop: input.shop,
        table: t,
        qrUrl: qrImageUrl(t.guestUrl, 280),
        qrPx: 280,
      }),
    )
    .join("\n");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Table standees</title>
<style>${STANDEE_CSS}</style></head><body><div class="grid">${cards}</div>
<script>window.onload=()=>setTimeout(()=>window.print(),400)</script>
</body></html>`;
}
