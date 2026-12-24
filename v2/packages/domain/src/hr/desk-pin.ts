/** Desk PIN pad accepts exactly 4 digits. Manager-set staff PINs must match the pad. */
export const DESK_PIN_PATTERN = /^\d{4}$/;

export function deskPinError(pin: string, confirmPin?: string): string | null {
  const trimmed = pin.trim();
  if (!DESK_PIN_PATTERN.test(trimmed)) {
    return "PIN must be exactly 4 digits";
  }
  if (confirmPin !== undefined && confirmPin.trim() !== trimmed) {
    return "PIN confirmation does not match";
  }
  return null;
}
