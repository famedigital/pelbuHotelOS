/** Desk stay billing mode — complementary = FOC (no tax invoice). */
export type StayBillingMode = "standard" | "complementary" | "no_bill";

export const BILLING_MODE_LABEL: Record<StayBillingMode, string> = {
  standard: "Billable",
  complementary: "Complementary",
  no_bill: "No bill",
};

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
