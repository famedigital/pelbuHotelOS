/**
 * Desk room holds — tap reserves the room-night on the server before the picker
 * treats it as selected. Other desks, including the same staff on a second
 * device, hide it on the next live hydrate.
 */
import { syncHoldRoomRemote, syncReleaseRoomHoldRemote } from "./fo-remote";
import { datesBetween, useFrontOfficeStore } from "./front-office-store";
import { forgetDeskHold, rememberDeskHold } from "./hold-session";

const RENEW_MS = 60_000;

type ActiveHold = {
  token: string;
  deskRoomId: string;
  stayDates: string[];
  bookingLineId?: string;
  timer: ReturnType<typeof setInterval> | null;
};

const active = new Map<string, ActiveHold>();

function nightsFor(checkIn: string, checkOut: string, fromDate?: string): string[] {
  const start = fromDate && fromDate > checkIn ? fromDate : checkIn;
  return datesBetween(start, checkOut);
}

export async function holdDeskRoom(input: {
  deskRoomId: string;
  checkIn: string;
  checkOut: string;
  fromDate?: string;
  bookingLineId?: string;
  /** Reuse a token when changing room inside the same picker. */
  previousToken?: string | null;
}): Promise<{ ok: true; holdToken: string } | { ok: false; error: string }> {
  if (useFrontOfficeStore.getState().apiOffline) {
    return { ok: false, error: "API offline — cannot hold a room" };
  }
  const stayDates = nightsFor(input.checkIn, input.checkOut, input.fromDate);
  if (stayDates.length === 0) return { ok: false, error: "No nights to hold" };
  if (input.previousToken) await releaseDeskHold(input.previousToken);
  const holdToken = crypto.randomUUID();
  const held = await syncHoldRoomRemote({
    deskRoomId: input.deskRoomId,
    stayDates,
    holdToken,
    bookingLineId: input.bookingLineId,
  });
  if (!held.ok) return held;
  const entry: ActiveHold = {
    token: holdToken,
    deskRoomId: input.deskRoomId,
    stayDates,
    bookingLineId: input.bookingLineId,
    timer: null,
  };
  entry.timer = setInterval(() => {
    void syncHoldRoomRemote({
      deskRoomId: entry.deskRoomId,
      stayDates: entry.stayDates,
      holdToken: entry.token,
      bookingLineId: entry.bookingLineId,
    }).then((res) => {
      if (!res.ok) console.warn("[room-hold] renew failed", res.error);
    });
  }, RENEW_MS);
  active.set(holdToken, entry);
  rememberDeskHold(holdToken, input.deskRoomId);
  void useFrontOfficeStore.getState().hydrateFromApi();
  return { ok: true, holdToken };
}

export async function releaseDeskHold(holdToken: string | null | undefined): Promise<void> {
  if (!holdToken) return;
  const entry = active.get(holdToken);
  if (entry?.timer) clearInterval(entry.timer);
  active.delete(holdToken);
  forgetDeskHold(holdToken);
  const released = await syncReleaseRoomHoldRemote(holdToken);
  if (!released.ok) console.warn("[room-hold] release failed", released.error);
}
