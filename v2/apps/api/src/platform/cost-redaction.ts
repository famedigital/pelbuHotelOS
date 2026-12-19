/**
 * Fail-closed cost-redaction helper (adapted from GoKora).
 * Role MUST come from verified JWT claims — never from client headers or body.
 */
const COST_VISIBLE_ROLES = new Set([
  "super_admin",
  "owner",
  "gm",
  "manager",
  "accountant",
  "accounts",
  "purchasing",
  "storekeeper",
]);

export function canViewCostPrice(verifiedRole: string | null | undefined): boolean {
  if (!verifiedRole) return false;
  return COST_VISIBLE_ROLES.has(verifiedRole.trim().toLowerCase());
}

export function redactCostFields<T extends Record<string, unknown>>(
  row: T,
  verifiedRole: string | null | undefined,
  keys: ReadonlyArray<string> = ["costPrice", "cost_price", "costPerBase", "cost_per_base", "unitCost", "unit_cost"],
): T {
  if (canViewCostPrice(verifiedRole)) return row;
  const copy: Record<string, unknown> = { ...row };
  for (const k of keys) {
    if (k in copy) {
      copy[k] = null;
    }
  }
  return copy as T;
}
