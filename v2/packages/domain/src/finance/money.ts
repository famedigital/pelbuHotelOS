/** Nu helpers for the finance books (Bhutan DRC GST 5%). */
import { roundNu } from "../gst/money.js";

export { roundNu };

export const FINANCE_GST_RATE = 0.05;

/** Split a GST-inclusive total into taxable + GST. */
export function splitGstInclusive(total: number, rate = FINANCE_GST_RATE) {
  const gst = roundNu(total - total / (1 + rate));
  return { taxable: roundNu(total - gst), gst, total: roundNu(total) };
}

export function inRange(day: string, from: string, to: string): boolean {
  const d = day.slice(0, 10);
  return d >= from && d <= to;
}

/** First and last day of the month containing `day` (YYYY-MM-DD). */
export function monthBounds(day: string): { from: string; to: string } {
  const [y, m] = day.slice(0, 7).split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}
