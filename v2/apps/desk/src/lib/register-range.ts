/** Thimphu business-day horizons for Purchase / Sales registers (GoKora RegisterRangeTools). */

export type RegisterHorizon = "today" | "week" | "month" | "all" | "custom";

export function thimphuDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Thimphu" }).format(now);
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00+06:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Thimphu" }).format(d);
}

export function boundsForHorizon(
  horizon: Exclude<RegisterHorizon, "custom">,
  today = thimphuDay(),
): { from: string; to: string } {
  if (horizon === "today") return { from: today, to: today };
  if (horizon === "week") return { from: addDaysIso(today, -6), to: today };
  if (horizon === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  return { from: "", to: "" };
}

export function textMatch(hay: string, needle: string): boolean {
  const n = needle.trim().toLowerCase();
  if (!n) return true;
  return hay.toLowerCase().includes(n);
}

export function minNumMatch(value: number, needle: string): boolean {
  const n = needle.trim();
  if (!n) return true;
  const min = Number(n);
  if (!Number.isFinite(min)) return true;
  return value >= min;
}
