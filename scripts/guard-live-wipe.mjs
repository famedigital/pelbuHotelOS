/**
 * Safety guard for any destructive maintenance script on a live property.
 * Adapted from GoKora's scripts/guard-live-wipe.mjs.
 *
 * Usage:
 *   import { assertLiveWipeAllowed } from "./guard-live-wipe.mjs";
 *   assertLiveWipeAllowed("demo-hotel");
 */
export function assertLiveWipeAllowed(propertySlug) {
  const slug = String(propertySlug ?? "").trim();
  if (!slug) {
    throw new Error("Property slug is required before running a destructive script.");
  }
  const allowed = String(process.env.HOS_ALLOW_PROPERTY_WIPE ?? "").trim();
  if (allowed !== slug) {
    throw new Error(
      `Refusing destructive operation on "${slug}". Set HOS_ALLOW_PROPERTY_WIPE=${slug} after taking a verified backup and obtaining explicit owner confirmation.`,
    );
  }
}
