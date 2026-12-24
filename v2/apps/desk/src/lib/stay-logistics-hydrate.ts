import type { StayLogistics } from "./stay-logistics-remote";

/**
 * Live FO hydrate can finish a reservations poll that started before
 * stay.updateLogistics committed. Keep the newer desk logistics so a saved
 * guide does not disappear from Groups / StayHub.
 */
export function pickHydratedLogistics(
  api: StayLogistics | null | undefined,
  prev: StayLogistics | null | undefined,
): StayLogistics | null {
  if (!api) return prev ?? null;
  if (prev && (prev.version ?? 0) > (api.version ?? 0)) return prev;
  return api;
}
