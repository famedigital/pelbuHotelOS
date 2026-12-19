/**
 * Manager / desk PIN authority — verified server-side via POST /v1/auth/verify-manager-pin.
 * Synchronous helper performs client-side format check + local HR store check for UI gating;
 * all privileged mutations enforce scrypt verification server-side.
 */
import { API_BASE, sessionBearer, sessionPropertyId } from "./api";
import { useEnterpriseOpsStore } from "./enterprise-ops-store";

const MANAGER_ROLE_RE = /(manager|gm|owner|admin|super_admin)/i;

export function verifyDeskManagerPin(
  pin: string,
): { ok: true; staffId: string; name: string } | { ok: false; error: string } {
  const trimmed = pin.trim();
  if (!/^\d{4,8}$/.test(trimmed)) {
    return { ok: false, error: "Enter a 4–8 digit manager PIN" };
  }
  const staff = useEnterpriseOpsStore.getState().hrStaff.filter((s) => s.active);
  const managers = staff.filter((s) => MANAGER_ROLE_RE.test(s.role));
  const pool = managers.length > 0 ? [...managers, ...staff] : staff;
  const hit = pool.find((s) => s.pin && s.pin === trimmed);
  if (hit) {
    return { ok: true, staffId: hit.id, name: hit.name };
  }
  return { ok: false, error: "Invalid manager PIN — ask a manager to enter their PIN" };
}

/** Authoritative server-side manager override PIN check (scrypt against v2.staff). */
export async function verifyDeskManagerPinRemote(
  pin: string,
): Promise<{ ok: true; staffId: string; name: string } | { ok: false; error: string }> {
  const trimmed = pin.trim();
  if (!/^\d{4,8}$/.test(trimmed)) {
    return { ok: false, error: "Enter a 4–8 digit manager PIN" };
  }
  try {
    const token = sessionBearer();
    const res = await fetch(`${API_BASE}/v1/auth/verify-manager-pin`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ pin: trimmed, propertyId: sessionPropertyId() }),
    });
    const body = (await res.json()) as
      | { ok: true; staffId: string; name: string }
      | { ok: false; error?: string };
    if (body.ok) return body;
    return { ok: false, error: body.error ?? "Invalid manager PIN" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[desk-pin] remote verify failed", { err: msg });
    return { ok: false, error: "Unable to verify manager PIN — check network connection" };
  }
}

/** Expected PIN for legacy local UI helpers — never returns a hardcoded fallback. */
export function deskManagerExpectedPin(): string {
  const staff = useEnterpriseOpsStore.getState().hrStaff.filter((s) => s.active);
  const mgr = staff.find((s) => MANAGER_ROLE_RE.test(s.role));
  return (mgr ?? staff[0])?.pin ?? "";
}
