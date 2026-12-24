import { deskPinError } from "@hos-v2/domain";
import { newIdempotencyKey, runCommandRaw, sessionPropertyId } from "./api";

export type StaffPinRow = {
  id: string;
  displayName: string;
  role: string;
  deskRole: string;
  employeeCode: string;
  department: string;
  active: boolean;
  pinSet: boolean;
  pinResetRequired: boolean;
  canLogin: boolean;
};

type DirectoryStaff = {
  id: string;
  display_name: string;
  role: string;
  desk_role?: string | null;
  employee_code?: string | null;
  department?: string | null;
  active: boolean;
  pin_set?: boolean;
  pin_reset_required?: boolean;
  can_login?: boolean;
};

function mapStaff(row: DirectoryStaff): StaffPinRow {
  return {
    id: row.id,
    displayName: row.display_name,
    role: row.role,
    deskRole: row.desk_role || row.role,
    employeeCode: row.employee_code || "",
    department: row.department || "",
    active: row.active !== false,
    pinSet: Boolean(row.pin_set),
    pinResetRequired: Boolean(row.pin_reset_required),
    canLogin: row.can_login !== false,
  };
}

export async function listStaffPinRoster(): Promise<
  { ok: true; staff: StaffPinRow[] } | { ok: false; error: string }
> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "Hotel session missing" };
  const res = await runCommandRaw<{ staff: DirectoryStaff[] }>("hr.directory.list", { propertyId });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, staff: (res.data.staff ?? []).map(mapStaff) };
}

export async function setStaffPinRemote(input: {
  staffId: string;
  pin: string;
  confirmPin: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "Hotel session missing" };
  const pinErr = deskPinError(input.pin, input.confirmPin);
  if (pinErr) return { ok: false, error: pinErr };
  const res = await runCommandRaw("hr.setStaffPin", {
    propertyId,
    staffId: input.staffId,
    pin: input.pin.trim(),
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function createStaffWithPinRemote(input: {
  displayName: string;
  role: string;
  pin?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "Hotel session missing" };
  const name = input.displayName.trim();
  if (!name) return { ok: false, error: "Name required" };
  if (input.pin) {
    const pinErr = deskPinError(input.pin);
    if (pinErr) return { ok: false, error: pinErr };
  }
  const res = await runCommandRaw("hr.createStaff", {
    propertyId,
    displayName: name,
    role: input.role.trim() || "fo_agent",
    pin: input.pin?.trim() || undefined,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}
