/** Round to 2dp Nu (BTN). */
export function roundNu(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}
