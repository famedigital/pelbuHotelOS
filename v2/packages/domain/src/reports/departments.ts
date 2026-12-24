/**
 * USALI-style revenue departments for folio postings.
 * Reversals are posted as kind `adjustment` with description
 * "Reversal · <original description> · <reason>", so they are classed by the
 * original description and net against the department they reverse.
 */
export type Department = "rooms" | "fnb" | "other_operated" | "misc" | "non_revenue";

export const DEPARTMENT_LABEL: Record<Department, string> = {
  rooms: "Rooms",
  fnb: "Food & beverage",
  other_operated: "Other operated (laundry, transport, spa)",
  misc: "Miscellaneous income",
  non_revenue: "Non-revenue (deposits, opening balances, payments)",
};

export const DEPARTMENT_ORDER: Department[] = ["rooms", "fnb", "other_operated", "misc", "non_revenue"];

const KIND_DEPARTMENT: Record<string, Department> = {
  room: "rooms",
  extra: "rooms",
  extra_bed: "rooms",
  fb: "fnb",
  pos: "fnb",
  minibar: "fnb",
  bar: "fnb",
  laundry: "other_operated",
  transport: "other_operated",
  spa: "other_operated",
  telephone: "other_operated",
  charge: "misc",
  misc: "misc",
  damage: "misc",
  opening_balance: "non_revenue",
  deposit: "non_revenue",
  payment: "non_revenue",
};

function departmentFromText(text: string): Department {
  const t = text.toLowerCase();
  if (/^(night audit room|room)\b/.test(t) || t.includes("extra bed")) return "rooms";
  if (/meal plan|breakfast|lunch|dinner|f&b|food|beverage|bar\b|restaurant|kot\b/.test(t)) return "fnb";
  if (/laundry|transport|airport|vehicle|spa|massage|telephone/.test(t)) return "other_operated";
  if (/^payment\b/.test(t)) return "non_revenue";
  if (/\bfoc\b|compl[ie]mentary|\brm \d/.test(t)) return "rooms";
  return "misc";
}

export function departmentForLine(kind: string, description: string): Department {
  if (kind === "adjustment") {
    const m = /^Reversal · (.+?)(?: · [^·]*)?$/.exec(description);
    return departmentFromText(m ? m[1]! : description);
  }
  return KIND_DEPARTMENT[kind] ?? departmentFromText(description);
}
