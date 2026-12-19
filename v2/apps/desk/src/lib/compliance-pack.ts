export type CompliancePackDoc = {
  id: string;
  department: "front_office" | "housekeeping" | "fnb" | "hr" | "finance" | "safety";
  title: string;
};

/** Tenant-parameterized 32-doc printable pack (27 forms + 4 wall posters + inspection cover). */
export const COMPLIANCE_PACK_DOCS: CompliancePackDoc[] = [
  { id: "fo-guest-register", department: "front_office", title: "Guest register / police manifest cover" },
  { id: "fo-checkin-sop", department: "front_office", title: "Check-in / passport capture SOP" },
  { id: "fo-lost-found", department: "front_office", title: "Lost and found register" },
  { id: "fo-complaint", department: "front_office", title: "Guest complaint log" },
  { id: "fo-key-control", department: "front_office", title: "Key and card control log" },
  { id: "hk-room-checklist", department: "housekeeping", title: "Room cleaning checklist" },
  { id: "hk-linen", department: "housekeeping", title: "Linen par stock sheet" },
  { id: "hk-chemical", department: "housekeeping", title: "Chemical dilution & MSDS index" },
  { id: "hk-public-area", department: "housekeeping", title: "Public area cleaning log" },
  { id: "fnb-temp", department: "fnb", title: "Cold / hot holding temperature log" },
  { id: "fnb-waste", department: "fnb", title: "Kitchen waste log" },
  { id: "fnb-cleaning", department: "fnb", title: "Kitchen cleaning schedule" },
  { id: "fnb-gas", department: "fnb", title: "LPG cylinder & leak check" },
  { id: "fnb-receiving", department: "fnb", title: "Goods receiving inspection" },
  { id: "fnb-allergen", department: "fnb", title: "Allergen declaration sheet" },
  { id: "hr-attendance", department: "hr", title: "Daily attendance sheet" },
  { id: "hr-leave", department: "hr", title: "Leave application form" },
  { id: "hr-induction", department: "hr", title: "Staff induction checklist" },
  { id: "hr-isr-ack", department: "hr", title: "ISR acknowledgement" },
  { id: "hr-ppe", department: "hr", title: "PPE issue register" },
  { id: "fin-cash-handover", department: "finance", title: "Cash handover / till close" },
  { id: "fin-petty", department: "finance", title: "Petty cash voucher" },
  { id: "fin-purchase", department: "finance", title: "Purchase request form" },
  { id: "saf-fire", department: "safety", title: "Fire extinguisher inspection" },
  { id: "saf-evac", department: "safety", title: "Evacuation drill record" },
  { id: "saf-incident", department: "safety", title: "Incident / accident report" },
  { id: "saf-first-aid", department: "safety", title: "First-aid kit checklist" },
  { id: "poster-fire", department: "safety", title: "Wall poster · Fire action" },
  { id: "poster-hygiene", department: "fnb", title: "Wall poster · Kitchen hygiene" },
  { id: "poster-guest", department: "front_office", title: "Wall poster · Guest rights & rates" },
  { id: "poster-evac", department: "safety", title: "Wall poster · Evacuation map cover" },
  { id: "dot-cover", department: "front_office", title: "DOT HCS 2024 inspection cover" },
];

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildCompliancePackHtml(input: {
  propertyName: string;
  propertySlug: string;
  tpn?: string;
  license?: string;
}): string {
  const name = esc(input.propertyName || "Hotel");
  const slug = esc(input.propertySlug || "");
  const tpn = esc(input.tpn || "—");
  const license = esc(input.license || "—");
  const rows = COMPLIANCE_PACK_DOCS.map(
    (d, i) =>
      `<tr><td>${i + 1}</td><td>${esc(d.department)}</td><td>${esc(d.title)}</td><td>☐</td></tr>`,
  ).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${name} compliance pack</title>
<style>
  body{font-family:Georgia,serif;color:#1a1a1a;margin:24px}
  h1{font-size:20px;margin:0 0 4px}
  p{margin:0 0 12px;font-size:12px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}
  th{background:#f4f1ea}
  @media print { button{display:none} }
</style></head><body>
  <h1>${name}</h1>
  <p>Compliance pack · ${slug} · TPN ${tpn} · DOT ${license} · ${COMPLIANCE_PACK_DOCS.length} documents</p>
  <table><thead><tr><th>#</th><th>Department</th><th>Document</th><th>Ready</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <p style="margin-top:16px">Printed for internal DOT / MoLHR / BAFRA readiness. Tenant identity is taken from the signed-in property.</p>
</body></html>`;
}
