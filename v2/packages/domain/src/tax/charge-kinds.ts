/**
 * Which taxes a folio charge carries, by kind. GST still needs the property's GST to be on;
 * this only says whether the kind is taxable at all.
 *
 * - Hotel services (room, F&B, laundry, minibar, hotel cab, early-departure fee): SC + GST.
 * - Damage and lost key recover a loss — no service was rendered, so no SC; GST per property.
 * - Paid out: money the hotel paid a third party for the guest (taxi, pharmacy) — pass-through,
 *   no SC and no GST.
 */
export const FOLIO_CHARGE_KINDS = [
  "room",
  "fb",
  "laundry",
  "minibar",
  "transport",
  "fee_early_departure",
  "damage",
  "lost_key",
  "paid_out",
] as const;

export type FolioChargeKind = (typeof FOLIO_CHARGE_KINDS)[number];

export type ChargeKindTaxPolicy = {
  scApplicable: boolean;
  gstApplicable: boolean;
};

const NO_SC_GST: ReadonlySet<string> = new Set(["damage", "lost_key"]);
const PASS_THROUGH: ReadonlySet<string> = new Set(["paid_out"]);

export function chargeKindTaxPolicy(kind: string): ChargeKindTaxPolicy {
  if (PASS_THROUGH.has(kind)) return { scApplicable: false, gstApplicable: false };
  if (NO_SC_GST.has(kind)) return { scApplicable: false, gstApplicable: true };
  return { scApplicable: true, gstApplicable: true };
}

export function isFolioChargeKind(kind: string): kind is FolioChargeKind {
  return (FOLIO_CHARGE_KINDS as readonly string[]).includes(kind);
}

export const CHARGE_KIND_LABEL: Record<FolioChargeKind, string> = {
  room: "Room",
  fb: "Food & beverage",
  laundry: "Laundry",
  minibar: "Minibar",
  transport: "Hotel cab",
  fee_early_departure: "Early departure fee",
  damage: "Room damage",
  lost_key: "Lost key",
  paid_out: "Paid out for guest",
};
