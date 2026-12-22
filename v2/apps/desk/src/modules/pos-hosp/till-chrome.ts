/**
 * Continuity till surfaces (T-D1) — Pine/Saffron tokens only; no backdrop-blur on Counter chrome.
 */

export const tillHospCanvas =
  "bg-[color:var(--canvas-bg)] dark:bg-slate-950";

export const tillHospMenuWash =
  "bg-[color:var(--glass-bg)] dark:bg-slate-900/40";

export const tillHospFindInput =
  "bg-[color:var(--input-bg)] dark:bg-slate-900/60";

export const tillStickyTableHead = "bg-[color:var(--glass-bg)]";

export const tillFooterBar =
  "bg-[color:var(--glass-bg-elevated)] dark:bg-slate-950/95";

export const tillMobileSubheader =
  "bg-[color:var(--glass-bg-elevated)] dark:bg-slate-900/95";

export const tillDockShell =
  "bg-[color:var(--glass-bg-elevated)]/90 dark:bg-slate-900/90";

export const tillTabletStrip =
  "bg-[color:var(--glass-bg)]/85 dark:bg-slate-950/70";

export const tillModifierSheet =
  "bg-[color:var(--glass-bg-elevated)] dark:bg-slate-950/95";

export const tillCartPillSurface =
  "bg-[color:var(--glass-bg-elevated)]/90 dark:bg-slate-900/90";

export const tillTabletCanvas =
  "bg-[color:var(--canvas-bg)] dark:bg-slate-950";

/** Source files audited for no backdrop-blur / raw hospitality hex (unit test). */
export const TILL_CHROME_AUDIT_PATHS = [
  "apps/v2/src/pages/pos/ScanHotkeyLegend.tsx",
  "apps/v2/src/pages/pos/ScanLinesTable.tsx",
  "apps/v2/src/pages/pos/ScanTotalsDock.tsx",
  "apps/v2/src/pages/pos/MobileTouchTill.tsx",
  "apps/v2/src/pages/pos/TabletTouchTill.tsx",
  "apps/v2/src/pages/pos/HospitalityTouchTill.tsx",
  "apps/v2/src/pages/pos/ModifierChipSheet.tsx",
  "apps/v2/src/components/mobile/CartPill.tsx",
  "apps/v2/src/pages/pos/menu-category-theme.ts",
] as const;

export const TILL_FORBIDDEN_HOSP_HEX = [
  "#efece7",
  "#f3f1ed",
  "#f8fafc",
  "#f4f1ec",
  "#0f3d2e",
] as const;