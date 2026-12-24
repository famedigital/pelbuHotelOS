import { newIdempotencyKey, runCommand, sessionPropertyId } from "./api";

export type GuestPreregStatus = {
  bookingId: string;
  token: string;
  expiresAt: string;
  submitted: boolean;
  expired: boolean;
};

export function issueGuestPrereg(bookingId: string) {
  return runCommand<{ token: string; expiresAt: string; submitted: boolean }>(
    "guestPrereg.issue",
    {
      propertyId: sessionPropertyId(),
      bookingId,
      idempotencyKey: newIdempotencyKey(),
    },
  );
}

export function listGuestPreregStatus(bookingIds: string[]) {
  return runCommand<{ rows: GuestPreregStatus[] }>("guestPrereg.status", {
    propertyId: sessionPropertyId(),
    bookingIds,
  });
}

export function guestPreregUrl(token: string): string {
  return `${window.location.origin}/prereg/${encodeURIComponent(token)}`;
}
