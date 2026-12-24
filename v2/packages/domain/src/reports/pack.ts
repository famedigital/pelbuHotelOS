import { compareRange } from "./ranges.js";
import type { ReportRange } from "./types.js";

/** Night-audit pack, in print order. Each id is a registered report. */
export const NIGHT_AUDIT_PACK_IDS = [
  "manager_flash",
  "daily_revenue_detail",
  "night_ledger",
  "room_revenue_audit",
  "tender_vs_cashier",
  "cashier_z",
  "voids_reversals",
  "arrivals_departures",
  "no_shows_cancellations",
  "tax_day_summary",
] as const;

export type NightAuditPackId = (typeof NIGHT_AUDIT_PACK_IDS)[number];

export type FlashWindows = {
  today: ReportRange;
  mtd: ReportRange;
  ytd: ReportRange;
  /** Same calendar day last year. Null only if the date cannot be shifted. */
  ly: ReportRange;
};

/** Manager's flash columns for one business date. */
export function flashWindows(asOf: string): FlashWindows {
  const ly = compareRange({ from: asOf, to: asOf }, "ly");
  return {
    today: { from: asOf, to: asOf },
    mtd: { from: `${asOf.slice(0, 7)}-01`, to: asOf },
    ytd: { from: `${asOf.slice(0, 4)}-01-01`, to: asOf },
    ly: ly ?? { from: asOf, to: asOf },
  };
}
