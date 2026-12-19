/**
 * Pure shift-gate math for restricting hotel desk access to published staff_shifts.
 * Ported from v1/web/src/lib/desk-shift-gate.ts with zero DB dependencies.
 */

export const DESK_OUTSIDE_SHIFT_MESSAGE =
  "Outside scheduled shift. Hotel desk is limited to your published rota window right now. Ask your GM if you need access outside shift.";

export const DEFAULT_HOTEL_TZ = "Asia/Thimphu";

export type StaffShiftWindow = {
  shift_date: string;
  starts_at: string;
  ends_at: string;
};

/** Owner / GM / manager / supervisor / hr_admin bypass scheduled shift gates. */
export function isDeskShiftBypassStaff(staff: {
  accessLevel?: string | null;
  deskRole?: string | null;
}): boolean {
  const access = (staff.accessLevel ?? "").trim().toLowerCase();
  if (
    access === "owner" ||
    access === "gm" ||
    access === "manager" ||
    access === "supervisor" ||
    access === "hr_admin" ||
    access === "super_admin"
  ) {
    return true;
  }
  const role = (staff.deskRole ?? "").trim().toLowerCase();
  return role === "owner" || role === "gm" || role === "manager" || role === "super_admin";
}

function normalizeHm(raw: string): string {
  const parts = raw.trim().split(":");
  const h = Math.max(0, Math.min(23, Number(parts[0] ?? 0) || 0));
  const m = Math.max(0, Math.min(59, Number(parts[1] ?? 0) || 0));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function hmToMinutes(raw: string): number {
  const [h, m] = normalizeHm(raw).split(":");
  return Number(h) * 60 + Number(m);
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, mo, d] = ymd.slice(0, 10).split("-").map((v) => Number(v) || 1);
  const dt = new Date(Date.UTC(y ?? 2026, (mo ?? 1) - 1, (d ?? 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function localDateAndHm(now: Date, timeZone: string): { date: string; hm: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hm: `${hour}:${get("minute")}`,
  };
}

/**
 * True when `now` (property local date + minutes since midnight) falls inside
 * the shift window. Overnight shifts (ends_at <= starts_at) span midnight into
 * the next calendar day.
 */
export function shiftCoversLocalNow(
  shift: StaffShiftWindow,
  localDate: string,
  localMinutes: number,
): boolean {
  const date = shift.shift_date.slice(0, 10);
  const start = hmToMinutes(String(shift.starts_at));
  const end = hmToMinutes(String(shift.ends_at));
  const overnight = end <= start;

  if (date === localDate) {
    if (overnight) return localMinutes >= start;
    return localMinutes >= start && localMinutes < end;
  }

  if (overnight && localDate === addDaysYmd(date, 1)) {
    return localMinutes < end;
  }

  return false;
}

export function anyShiftCoversLocalNow(
  shifts: ReadonlyArray<StaffShiftWindow>,
  now: Date = new Date(),
  timeZone: string = DEFAULT_HOTEL_TZ,
): boolean {
  const { date, hm } = localDateAndHm(now, timeZone);
  const localMinutes = hmToMinutes(hm);
  return shifts.some((s) => shiftCoversLocalNow(s, date, localMinutes));
}
