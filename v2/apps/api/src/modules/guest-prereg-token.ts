const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;

export function isGuestPreregToken(raw: string): boolean {
  return TOKEN_RE.test(raw);
}

export function guestPreregOpenStatus(status: string): boolean {
  return status !== "checked_out" && status !== "cancelled" && status !== "no_show";
}

export function guestPreregPassportOk(raw: string): boolean {
  const id = raw.trim();
  if (!id) return false;
  if (/^pending$/i.test(id) || /^PARTY:/i.test(id)) return false;
  return id.length >= 4 && id.length <= 64;
}
