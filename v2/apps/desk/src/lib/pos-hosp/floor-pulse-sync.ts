/**
 * Pure floor-sync decisions for HospitalityTouchTill pulse loop (MSI WebView2).
 * Unit-tested — keep UI effects out of this module.
 */

export const FLOOR_PULSE_FAIL_FORCE_AFTER = 2;
export const FLOOR_SAFETY_PULL_MS = 5000;

export function nextPulseFailStreak(ok: boolean, prevStreak: number): number {
  return ok ? 0 : prevStreak + 1;
}

/** After consecutive pulse failures, force a full floor pull. */
export function shouldForceFloorPullAfterPulseFail(failStreak: number): boolean {
  return failStreak >= FLOOR_PULSE_FAIL_FORCE_AFTER;
}

/** Pull when fingerprint changed or the MSI safety interval elapsed. */
export function shouldFloorSafetyOrPulsePull(input: {
  pulseChanged: boolean;
  msSinceSafetyPull: number;
  safetyMs?: number;
}): boolean {
  const safetyMs = input.safetyMs ?? FLOOR_SAFETY_PULL_MS;
  return input.pulseChanged || input.msSinceSafetyPull >= safetyMs;
}
