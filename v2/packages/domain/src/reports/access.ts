import type { ReportTier } from "./types.js";

/**
 * Who may open which report tier.
 * finance  – owner / GM / admin / accountant (P&L, ledgers, AR/AP, trial balance)
 * daily    – finance roles + FO manager + night auditor (night audit pack, revenue, tax)
 * fnb      – finance roles + F&B manager
 * stock    – finance roles + F&B manager + storekeeper
 */
const FINANCE = ["owner", "gm", "admin", "accountant", "platform_admin"] as const;

const TIER_ROLES: Record<ReportTier, ReadonlySet<string>> = {
  finance: new Set(FINANCE),
  daily: new Set([...FINANCE, "fo_manager", "night_auditor"]),
  fnb: new Set([...FINANCE, "fb_manager"]),
  stock: new Set([...FINANCE, "fb_manager", "storekeeper"]),
};

export type ReportViewer = {
  /** Token role (staff, owner, super_admin, hotel_desk, agent…). */
  role: string;
  deskRole?: string | null;
};

function normalizeDeskRole(r: string | null | undefined): string {
  return String(r ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function reportTierAllowed(viewer: ReportViewer, tier: ReportTier): boolean {
  if (viewer.role === "super_admin" || viewer.role === "owner") return true;
  if (viewer.role !== "staff") return false;
  return TIER_ROLES[tier].has(normalizeDeskRole(viewer.deskRole));
}
