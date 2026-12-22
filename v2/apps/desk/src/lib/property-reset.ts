/**
 * Hotel switch / login: blank every tenant-scoped desk cache before the next
 * property's hydrate lands, so one hotel's rooms, cards, agents, maids or print
 * profile can never paint on another.
 */
import { useCommercialStore } from "./commercial-store";
import { useFrontOfficeStore } from "./front-office-store";
import { useOpsStore } from "./ops-store";
import { fetchAuthStaff } from "./pin-auth-api";
import { clearTenantRoomTypes } from "./rate-sheet-inventory";
import { useSettingsStore } from "./settings-store";

export function resetDeskTenantState(propertyId: string): void {
  useFrontOfficeStore.getState().resetForProperty(propertyId);
  useCommercialStore.getState().resetForProperty();
  useSettingsStore.getState().resetForProperty(propertyId);
  useOpsStore.getState().resetForProperty();
  clearTenantRoomTypes();
}

/** Housekeeping roster from the property's real staff list. */
export async function hydrateMaidsRemote(
  propertySlug: string,
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  if (!propertySlug) return { ok: false, error: "No property slug for staff list" };
  try {
    const { staff } = await fetchAuthStaff(propertySlug);
    useOpsStore.getState().setMaidsFromStaff(staff);
    return { ok: true, count: useOpsStore.getState().maids.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Staff list failed";
    console.error("[ops] maid roster hydrate failed", { propertySlug, err });
    return { ok: false, error: msg };
  }
}
