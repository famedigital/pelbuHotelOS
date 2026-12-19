/** Agency trip spine helpers (M05). No I/O. */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type TripCalendarDay = {
  dayIndex: number;
  date: string;
};

function parseIsoDate(iso: string): Date {
  const m = ISO_DATE.exec(iso.trim());
  if (!m) throw new Error("INVALID_TRIP_DATE");
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new Error("INVALID_TRIP_DATE");
  }
  return dt;
}

function formatIsoDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

/** Expand startDate into dayCount contiguous calendar days (1–30). */
export function expandTripCalendarDays(
  startDate: string,
  dayCount: number,
): TripCalendarDay[] {
  if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 30) {
    throw new Error("INVALID_DAY_COUNT");
  }
  const start = parseIsoDate(startDate);
  const out: TripCalendarDay[] = [];
  for (let i = 0; i < dayCount; i++) {
    const dt = new Date(start);
    dt.setUTCDate(start.getUTCDate() + i);
    out.push({ dayIndex: i, date: formatIsoDate(dt) });
  }
  return out;
}

/** Assert dayIndex 0..n-1 contiguous and dates match expand from first. */
export function assertContiguousTripDays(
  days: readonly TripCalendarDay[],
): void {
  if (days.length < 1 || days.length > 30) {
    throw new Error("INVALID_DAY_COUNT");
  }
  const sorted = [...days].sort((a, b) => a.dayIndex - b.dayIndex);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i]!.dayIndex !== i) throw new Error("NON_CONTIGUOUS_DAYS");
  }
  const expected = expandTripCalendarDays(sorted[0]!.date, sorted.length);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i]!.date !== expected[i]!.date) {
      throw new Error("NON_CONTIGUOUS_DATES");
    }
  }
}

export function formatTripCode(year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new Error("INVALID_TRIP_YEAR");
  }
  if (!Number.isInteger(seq) || seq < 1 || seq > 9999) {
    throw new Error("INVALID_TRIP_SEQ");
  }
  return `TRP-${year}-${String(seq).padStart(4, "0")}`;
}
