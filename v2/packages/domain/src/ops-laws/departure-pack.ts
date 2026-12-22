/**
 * Tomorrow's departures + guide sign-off pack.
 * Groups departing stays by tour party so each guide signs one sheet
 * confirming rooms, pax, bags, and what must be cleared before the bus leaves.
 */

export type DepartureStayInput = {
  stayId: string;
  confirmationNo: string;
  status: string;
  guestName: string;
  roomNumber: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  bags: number;
  groupId: string | null;
  groupName: string | null;
  agencyName: string | null;
  /** Agency / master folio balance (bill-to-company). */
  masterBalance: number;
  /** Guest incidentals the guest must settle at the desk. */
  personalBalance: number;
  notes: string;
};

export type DepartureGroupMeta = {
  name: string;
  agencyName: string;
  guideName: string;
  guideLicense: string;
  guidePhone: string;
  driverName: string;
  vehicleNo: string;
};

export type DepartureSheet = {
  key: string;
  kind: "group" | "fit";
  title: string;
  agencyName: string;
  guide: DepartureGroupMeta | null;
  rows: DepartureStayInput[];
  rooms: number;
  pax: number;
  bags: number;
  masterBalance: number;
  personalBalance: number;
  /** Rooms with guest incidentals still open — guide must chase before departure. */
  personalOpenRooms: number;
};

export type DeparturePack = {
  date: string;
  sheets: DepartureSheet[];
  totals: { rooms: number; pax: number; bags: number; personalOpenRooms: number };
};

const EXCLUDED_STATUS = new Set(["cancelled", "no_show", "checked_out"]);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function roomSort(a: DepartureStayInput, b: DepartureStayInput): number {
  return (a.roomNumber ?? "~").localeCompare(b.roomNumber ?? "~", undefined, { numeric: true });
}

export function buildDeparturePack(input: {
  date: string;
  stays: DepartureStayInput[];
  groupMeta: Record<string, DepartureGroupMeta | undefined>;
}): DeparturePack {
  const departing = input.stays.filter(
    (s) => s.checkOut === input.date && !EXCLUDED_STATUS.has(s.status),
  );
  const byKey = new Map<string, DepartureStayInput[]>();
  for (const s of departing) {
    const key = s.groupId ? `g:${s.groupId}` : "fit";
    const list = byKey.get(key) ?? [];
    list.push(s);
    byKey.set(key, list);
  }

  const sheets: DepartureSheet[] = [];
  for (const [key, list] of byKey) {
    const rows = [...list].sort(roomSort);
    const groupId = key.startsWith("g:") ? key.slice(2) : null;
    const meta = groupId ? input.groupMeta[groupId] ?? null : null;
    const first = rows[0]!;
    sheets.push({
      key,
      kind: groupId ? "group" : "fit",
      title: groupId ? meta?.name || first.groupName || groupId : "FIT / individual departures",
      agencyName: groupId ? meta?.agencyName || first.agencyName || "Direct" : "Various",
      guide: meta,
      rows,
      rooms: rows.length,
      pax: rows.reduce((s, r) => s + Math.max(0, r.adults) + Math.max(0, r.children), 0),
      bags: rows.reduce((s, r) => s + Math.max(0, r.bags), 0),
      masterBalance: round2(rows.reduce((s, r) => s + r.masterBalance, 0)),
      personalBalance: round2(rows.reduce((s, r) => s + Math.max(0, r.personalBalance), 0)),
      personalOpenRooms: rows.filter((r) => r.personalBalance > 0.009).length,
    });
  }

  sheets.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "group" ? -1 : 1;
    return a.title.localeCompare(b.title);
  });

  return {
    date: input.date,
    sheets,
    totals: {
      rooms: sheets.reduce((s, x) => s + x.rooms, 0),
      pax: sheets.reduce((s, x) => s + x.pax, 0),
      bags: sheets.reduce((s, x) => s + x.bags, 0),
      personalOpenRooms: sheets.reduce((s, x) => s + x.personalOpenRooms, 0),
    },
  };
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function nu(n: number): string {
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Self-contained printable HTML (one page per party). */
export function renderDeparturePackHtml(pack: DeparturePack, hotelName: string): string {
  const hotel = esc(hotelName || "Hotel");
  const pages = pack.sheets
    .map((sh) => {
      const guide = sh.guide
        ? `<div class="meta">
            <div><b>Guide</b> ${esc(sh.guide.guideName || "—")} · Licence ${esc(sh.guide.guideLicense || "—")} · ${esc(sh.guide.guidePhone || "—")}</div>
            <div><b>Driver</b> ${esc(sh.guide.driverName || "—")} · Vehicle ${esc(sh.guide.vehicleNo || "—")}</div>
          </div>`
        : "";
      const rows = sh.rows
        .map(
          (r, i) => `<tr>
            <td>${i + 1}</td>
            <td class="b">${esc(r.roomNumber ?? "—")}</td>
            <td>${esc(r.guestName)}<div class="sub">${esc(r.confirmationNo)}${r.notes ? ` · ${esc(r.notes)}` : ""}</div></td>
            <td class="c">${r.adults + r.children}</td>
            <td class="c">${r.bags || ""}</td>
            <td class="r">${sh.kind === "group" ? nu(r.masterBalance) : ""}</td>
            <td class="r ${r.personalBalance > 0.009 ? "due" : ""}">${r.personalBalance > 0.009 ? nu(r.personalBalance) : "—"}</td>
            <td class="c">☐</td>
            <td class="sig"></td>
          </tr>`,
        )
        .join("");
      const signoff =
        sh.kind === "group"
          ? `<div class="signs">
              <div><span></span>Guide signature &amp; time</div>
              <div><span></span>Front office</div>
              <div><span></span>Housekeeping room check</div>
            </div>
            <p class="note">Guide confirms room list, pax and bag count above. Guest extras (right column) must be paid at the desk before keys are returned.</p>`
          : `<div class="signs"><div><span></span>Front office</div><div><span></span>Night auditor</div></div>`;
      return `<section class="page">
        <header>
          <div class="hotel">${hotel}</div>
          <h1>Departures · ${esc(pack.date)}</h1>
          <h2>${esc(sh.title)} <small>· ${esc(sh.agencyName)}</small></h2>
          ${guide}
          <div class="kpi">${sh.rooms} rooms · ${sh.pax} pax · ${sh.bags} bags${
            sh.kind === "group" ? ` · Agency balance Nu ${nu(sh.masterBalance)}` : ""
          } · Guest extras due Nu ${nu(sh.personalBalance)} (${sh.personalOpenRooms} room${sh.personalOpenRooms === 1 ? "" : "s"})</div>
        </header>
        <table>
          <thead><tr><th>#</th><th>Room</th><th>Guest</th><th>Pax</th><th>Bags</th><th>${sh.kind === "group" ? "Agency Nu" : ""}</th><th>Extras due Nu</th><th>Key</th><th>Guest sign</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${signoff}
      </section>`;
    })
    .join("");
  const empty =
    pack.sheets.length === 0
      ? `<section class="page"><div class="hotel">${hotel}</div><h1>Departures · ${esc(pack.date)}</h1><p>No departures scheduled.</p></section>`
      : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${hotel} departures ${esc(pack.date)}</title>
<style>
  body{font-family:Georgia,serif;color:#111;margin:0}
  .page{padding:18px 22px;page-break-after:always}
  .page:last-child{page-break-after:auto}
  .hotel{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#6b5a2e}
  h1{font-size:18px;margin:2px 0}
  h2{font-size:15px;margin:0 0 6px}
  h2 small{font-weight:normal;color:#444}
  .meta{font-size:12px;margin:4px 0}
  .kpi{font-size:12px;margin:6px 0 10px;padding:6px 8px;background:#f4f1ea;border:1px solid #d8d0bc}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th,td{border:1px solid #bbb;padding:5px 6px;text-align:left;vertical-align:top}
  th{background:#f4f1ea;font-size:11px}
  .c{text-align:center}.r{text-align:right;font-variant-numeric:tabular-nums}.b{font-weight:bold}
  .sub{font-size:10px;color:#555}
  .due{font-weight:bold;color:#991b1b}
  .sig{width:120px}
  .signs{display:flex;gap:24px;margin-top:28px;font-size:11px}
  .signs div{flex:1}
  .signs span{display:block;border-top:1px solid #111;margin-bottom:4px;height:28px}
  .note{font-size:10px;color:#444;margin-top:10px}
</style></head><body>${pages}${empty}
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script>
</body></html>`;
}
