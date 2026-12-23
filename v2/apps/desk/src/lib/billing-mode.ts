/**
 * Desk stay billing mode.
 * - complementary: full FOC (room + meals free, no tax invoice)
 * - room_foc: room free, meal plan still charged (tax invoice allowed on meals)
 */
export type StayBillingMode = "standard" | "complementary" | "room_foc" | "no_bill";

export const STAY_BILLING_MODES: readonly StayBillingMode[] = [
  "standard",
  "complementary",
  "room_foc",
  "no_bill",
];

export const BILLING_MODE_LABEL: Record<StayBillingMode, string> = {
  standard: "Billable",
  complementary: "Complementary",
  room_foc: "Room FOC · meals charged",
  no_bill: "No bill",
};

/** Compact label for segmented toggles. */
export const BILLING_MODE_SHORT: Record<StayBillingMode, string> = {
  standard: "Billable",
  complementary: "FOC",
  room_foc: "Room FOC",
  no_bill: "No bill",
};

export const BILLING_MODE_HINT: Record<StayBillingMode, string> = {
  standard: "Room and meals charged · tax invoice allowed",
  complementary: "Room and meals free · no tax invoice",
  room_foc: "Room free · meal plan still charged · tax invoice allowed on meals",
  no_bill: "No guest bill · no tax invoice",
};

/** Modes that may carry a gapless tax invoice (something taxable is still charged). */
export function billingModeAllowsTaxInvoice(mode: StayBillingMode): boolean {
  return mode === "standard" || mode === "room_foc";
}

type NightPlan = { nightlyNet: number; mealPlan: string; extraBed?: boolean };

/** Full FOC: room, meal package and extra bed all free. */
export function fullFocRatePatch<P extends NightPlan>(stay: { dailyPlans?: P[] }) {
  const dailyPlans = stay.dailyPlans?.map((d) => ({ ...d, nightlyNet: 0, mealPlan: "EP" as const, extraBed: false }));
  return { nightlyNet: 0, mealPlan: "EP" as const, ...(dailyPlans ? { dailyPlans } : {}) };
}

/** Room FOC: room nights Nu 0; each night's meal plan (and extra bed) keeps posting. */
export function roomFocRatePatch<P extends NightPlan, M extends string>(stay: { dailyPlans?: P[]; mealPlan: M }) {
  const dailyPlans = stay.dailyPlans?.map((d) => ({ ...d, nightlyNet: 0 }));
  return { nightlyNet: 0, mealPlan: stay.mealPlan, ...(dailyPlans ? { dailyPlans } : {}) };
}

export function isStayBillingMode(v: unknown): v is StayBillingMode {
  return typeof v === "string" && (STAY_BILLING_MODES as readonly string[]).includes(v);
}
export function stayBillingMode(
  stay: Pick<{ billingMode?: StayBillingMode }, "billingMode">,
): StayBillingMode {
  return stay.billingMode ?? "standard";
}

/** Notes marker used by older desk builds before billing_mode column. */
export function billingModeFromNotes(
  notes: string | null | undefined,
): StayBillingMode | undefined {
  if (!notes?.trim()) return undefined;
  if (
    /foc complementary/i.test(notes) ||
    /complementary — do not issue tax invoice/i.test(notes) ||
    /complementary - do not issue tax invoice/i.test(notes)
  ) {
    return "complementary";
  }
  return undefined;
}
