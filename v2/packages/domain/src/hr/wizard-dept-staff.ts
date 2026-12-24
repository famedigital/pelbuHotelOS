import { deskPinError } from "./desk-pin.js";

/** Department seats collected on hotel setup. Each needs a name and a unique 4-digit PIN. */
export const WIZARD_DEPT_STAFF = [
  {
    role: "gm",
    label: "GM",
    deskRole: "gm",
    employeeCode: "WIZ-GM",
    homeRoute: "/desk",
  },
  {
    role: "manager",
    label: "Manager",
    deskRole: "fo_manager",
    employeeCode: "WIZ-MANAGER",
    homeRoute: "/desk",
  },
  {
    role: "fo",
    label: "FO",
    deskRole: "fo_agent",
    employeeCode: "WIZ-FO",
    homeRoute: "/desk",
  },
  {
    role: "fnb",
    label: "F&B",
    deskRole: "fnb",
    employeeCode: "WIZ-FNB",
    homeRoute: "/pos",
  },
  {
    role: "hk",
    label: "HK",
    deskRole: "hk",
    employeeCode: "WIZ-HK",
    homeRoute: "/housekeeping",
  },
] as const;

export type WizardDeptRole = (typeof WIZARD_DEPT_STAFF)[number]["role"];

export type WizardDeptStaffDraft = {
  role: string;
  displayName: string;
  pin: string;
};

export type WizardDeptStaffSeat = {
  role: WizardDeptRole;
  label: string;
  deskRole: string;
  employeeCode: string;
  homeRoute: string;
  displayName: string;
  pin: string;
};

const ROLE_SET = new Set<string>(WIZARD_DEPT_STAFF.map((seat) => seat.role));

export function wizardDeptSeat(role: string): (typeof WIZARD_DEPT_STAFF)[number] | null {
  return WIZARD_DEPT_STAFF.find((seat) => seat.role === role) ?? null;
}

/**
 * Fail-closed check for the five setup staff rows.
 * Returns the first staff-facing error, or null when every seat is ready to save.
 */
export function wizardDeptStaffError(rows: readonly WizardDeptStaffDraft[]): string | null {
  if (rows.length !== WIZARD_DEPT_STAFF.length) {
    return "Enter a name and PIN for GM, Manager, FO, F&B, and HK";
  }

  const seenRoles = new Set<string>();
  const seenPins = new Map<string, string>();

  for (const seat of WIZARD_DEPT_STAFF) {
    const row = rows.find((item) => item.role === seat.role);
    if (!row) return `Enter a name and PIN for ${seat.label}`;
    if (seenRoles.has(row.role)) return `${seat.label} is listed twice`;
    seenRoles.add(row.role);

    const name = row.displayName.trim();
    if (!name) return `${seat.label} name is required`;
    if (name.length > 80) return `${seat.label} name is too long`;

    const pinErr = deskPinError(row.pin);
    if (pinErr) return `${seat.label}: ${pinErr}`;

    const pin = row.pin.trim();
    const takenBy = seenPins.get(pin);
    if (takenBy) return `${seat.label} PIN is already used by ${takenBy}`;
    seenPins.set(pin, seat.label);
  }

  for (const row of rows) {
    if (!ROLE_SET.has(row.role)) return `Unknown staff role ${row.role}`;
  }

  return null;
}

/** Canonical seats after validation. Throws if the drafts are not ready. */
export function normalizeWizardDeptStaff(
  rows: readonly WizardDeptStaffDraft[],
): WizardDeptStaffSeat[] {
  const error = wizardDeptStaffError(rows);
  if (error) throw new Error(error);
  return WIZARD_DEPT_STAFF.map((seat) => {
    const row = rows.find((item) => item.role === seat.role);
    if (!row) throw new Error(`Enter a name and PIN for ${seat.label}`);
    return {
      role: seat.role,
      label: seat.label,
      deskRole: seat.deskRole,
      employeeCode: seat.employeeCode,
      homeRoute: seat.homeRoute,
      displayName: row.displayName.trim(),
      pin: row.pin.trim(),
    };
  });
}
