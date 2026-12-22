/**
 * High-visibility Kitchen Order Ticket (KOT) / Bar Order Ticket (BOT).
 * Thermal 80mm / 58mm — enterprise slip: shop · table · source · station · meta bar.
 */

export type KotStation = "kitchen" | "bar" | "beverage" | "bakery";

export type KotOrderSource = "counter" | "qr" | "takeaway" | "delivery" | "walk-in";

export type KotLine = {
  name: string;
  qty: number;
  note?: string;
  /** Defaults to kitchen when omitted. */
  station?: KotStation;
};

export type KotTicketInput = {
  tableLabel: string;
  station: KotStation;
  serverName: string;
  sequence: number;
  at?: string;
  status?: "new" | "repeat";
  lines: KotLine[];
  paper?: "80" | "58";
  /** Shop display name on slip header */
  shopName?: string;
  /** How the lines were taken */
  orderSource?: KotOrderSource;
};

function padSeq(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(3, "0");
}

function tableBanner(label: string): string {
  const raw = String(label || "").replace(/^table\s*/i, "").trim() || "?";
  const num = /^\d+$/.test(raw) ? raw.padStart(2, "0").slice(-2) : raw.toUpperCase();
  return `TABLE ${num}`;
}

function stationBadge(station: KotStation): string {
  if (station === "bar" || station === "beverage") return "BAR · BOT";
  if (station === "bakery") return "BAKERY · KOT";
  return "KITCHEN · KOT";
}

function sourceLabel(source?: KotOrderSource): string {
  switch (source) {
    case "qr":
      return "QR ORDER · Guest menu";
    case "takeaway":
      return "TAKEAWAY";
    case "delivery":
      return "DELIVERY";
    case "walk-in":
      return "WALK-IN";
    case "counter":
    default:
      return "COUNTER ORDER";
  }
}

function lineStation(line: KotLine): KotStation {
  return line.station || "kitchen";
}

function matchesStation(line: KotLine, station: KotStation): boolean {
  const s = lineStation(line);
  if (station === "bar" || station === "beverage") {
    return s === "bar" || s === "beverage";
  }
  if (station === "bakery") return s === "bakery";
  return s === "kitchen" || (!line.station && station === "kitchen");
}

function thimphuStamp(iso?: string): string {
  return new Date(iso || Date.now()).toLocaleString("en-BT", {
    timeZone: "Asia/Thimphu",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function filterKotLines(input: KotTicketInput): KotLine[] {
  return input.lines.filter((l) => matchesStation(l, input.station) && l.qty > 0);
}

/** Plain-text ESC/POS-ish ticket body. */
export function buildKotTicketText(input: KotTicketInput): string {
  const lines = filterKotLines(input);
  const status = input.status === "repeat" ? "RUNNER REPEAT" : "NEW ORDER";
  const kind = stationBadge(input.station);
  const prefix = input.station === "bar" || input.station === "beverage" ? "BOT" : "KOT";
  const shop = String(input.shopName || "").trim() || "Restaurant";
  const out: string[] = [
    shop.toUpperCase(),
    tableBanner(input.tableLabel),
    kind,
    sourceLabel(input.orderSource),
    `Server: ${input.serverName}`,
    `${prefix} #${padSeq(input.sequence)}`,
    thimphuStamp(input.at),
    "--------------------------------",
  ];
  for (const l of lines) {
    out.push(`[ ${l.qty} ] ${l.name}`);
    if (l.note?.trim()) out.push(`>>> NOTE: ${l.note.trim().toUpperCase()}`);
  }
  out.push("--------------------------------");
  out.push(`Items: ${lines.length}`);
  out.push(status);
  out.push("Hotel OS");
  return out.join("\n");
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildKotTicketHtml(input: KotTicketInput): string {
  const lines = filterKotLines(input);
  const status = input.status === "repeat" ? "RUNNER REPEAT" : "NEW ORDER";
  const kind = stationBadge(input.station);
  const prefix = input.station === "bar" || input.station === "beverage" ? "BOT" : "KOT";
  const shop = String(input.shopName || "").trim() || "Restaurant";
  const source = sourceLabel(input.orderSource);
  const isQr = input.orderSource === "qr";
  const widthMm = input.paper === "58" ? 54 : 72;
  const seq = padSeq(input.sequence);
  const when = thimphuStamp(input.at);
  const body = lines
    .map((l) => {
      const note = l.note?.trim()
        ? `<p class="note">NOTE · ${esc(l.note.trim().toUpperCase())}</p>`
        : "";
      return `<div class="line"><div class="row"><span class="qty">${l.qty}</span><span class="name">${esc(l.name)}</span></div>${note}</div>`;
    })
    .join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${esc(prefix)} ${esc(tableBanner(input.tableLabel))}</title>
<style>
  @page { margin: 2mm; size: ${input.paper === "58" ? "58mm" : "80mm"} auto; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    color: #0f172a; background: #fff;
    width: ${widthMm}mm; padding: 6px 5px 8px;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .shop {
    text-align: center; font-size: 13px; font-weight: 900;
    letter-spacing: 0.12em; text-transform: uppercase; color: #0f3d2e;
    line-height: 1.2; margin: 0 0 6px;
  }
  .rule { border: 0; border-top: 2px solid #0f172a; margin: 6px 0; }
  .rule-dash { border: 0; border-top: 1px dashed #64748b; margin: 6px 0; }
  .table {
    text-align: center; font-size: 32px; font-weight: 900;
    letter-spacing: 0.04em; line-height: 1.05; margin: 4px 0 2px;
  }
  .station {
    text-align: center; font-size: 14px; font-weight: 800;
    letter-spacing: 0.1em; margin: 2px 0 4px;
  }
  .source {
    text-align: center; font-size: 12px; font-weight: 800;
    letter-spacing: 0.08em; padding: 5px 6px; margin: 0 0 6px;
    border: 2px solid #0f172a;
    ${isQr ? "background:#0f172a;color:#fff;" : "background:#fff;color:#0f172a;"}
  }
  .meta-block {
    border: 1.5px solid #0f172a; padding: 6px 7px; margin: 0 0 6px;
  }
  .meta-kot {
    font-size: 14px; font-weight: 900; letter-spacing: 0.04em;
    line-height: 1.2; margin: 0 0 3px;
  }
  .meta-kot span { font-variant-numeric: tabular-nums; }
  .meta-when {
    font-size: 11px; font-weight: 700; color: #0f172a;
    line-height: 1.3; margin: 0 0 2px;
  }
  .meta-server {
    font-size: 10px; font-weight: 600; color: #334155; margin: 0;
  }
  .line { margin: 8px 0; }
  .row { display: flex; align-items: flex-start; gap: 8px; }
  .qty {
    flex: 0 0 34px; width: 34px; height: 34px;
    display: inline-flex; align-items: center; justify-content: center;
    border: 2.5px solid #0f172a; font-size: 18px; font-weight: 900;
  }
  .name {
    flex: 1; font-size: 17px; font-weight: 900; line-height: 1.2;
    padding-top: 4px; word-break: break-word;
  }
  .note {
    margin: 5px 0 0 42px; font-size: 13px; font-weight: 800;
    background: #0f172a; color: #fff; display: inline-block; padding: 4px 8px;
  }
  .foot-row {
    display: flex; justify-content: space-between;
    font-size: 12px; font-weight: 700; margin: 2px 0;
  }
  .status {
    text-align: center; margin-top: 8px; padding: 7px;
    border: 2.5px solid #0f172a; font-size: 14px; font-weight: 900; letter-spacing: 0.12em;
  }
  .brand {
    text-align: center; margin-top: 8px; font-size: 10px; font-weight: 800;
    letter-spacing: 0.16em; text-transform: uppercase; color: #0f172a;
  }
</style></head><body>
  <p class="shop" data-testid="kot-shop">${esc(shop)}</p>
  <hr class="rule" />
  <p class="table">${esc(tableBanner(input.tableLabel))}</p>
  <p class="station">${esc(kind)}</p>
  <p class="source">${esc(source)}</p>
  <div class="meta-block" data-testid="kot-meta">
    <p class="meta-kot" data-testid="kot-number">${esc(prefix)} #<span>${seq}</span></p>
    <p class="meta-when" data-testid="kot-datetime">${esc(when)}</p>
    <p class="meta-server">Server · ${esc(input.serverName)} · Asia/Thimphu</p>
  </div>
  <hr class="rule-dash" />
  ${body || "<p class=\"meta-server\">No items for this station</p>"}
  <hr class="rule" />
  <div class="foot-row"><span>Items</span><span>${lines.length}</span></div>
  <p class="status">${esc(status)}</p>
  <p class="brand" data-testid="kot-brand">Hotel OS</p>
</body></html>`;
}
