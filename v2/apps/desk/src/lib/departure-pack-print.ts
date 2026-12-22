import {
  buildDeparturePack,
  renderDeparturePackHtml,
  type DepartureGroupMeta,
  type DeparturePack,
} from "@hos-v2/domain";
import { folioBalance, type GroupMeta, type Stay } from "./front-office-store";

export function departurePackFromStays(
  date: string,
  stays: Stay[],
  groupMeta: Record<string, GroupMeta>,
): DeparturePack {
  const meta: Record<string, DepartureGroupMeta> = {};
  for (const [id, g] of Object.entries(groupMeta)) {
    meta[id] = {
      name: g.name,
      agencyName: g.agencyName,
      guideName: g.guideName,
      guideLicense: g.guideLicense,
      guidePhone: g.guidePhone,
      driverName: g.driverName,
      vehicleNo: g.vehicleNo,
    };
  }
  const seenAgencyFolio = new Set<string>();
  return buildDeparturePack({
    date,
    groupMeta: meta,
    stays: stays.map((s) => {
      const sharedSeen = s.apiAgencyFolioId ? seenAgencyFolio.has(s.apiAgencyFolioId) : false;
      if (
        s.apiAgencyFolioId &&
        s.checkOut === date &&
        !["cancelled", "no_show", "checked_out"].includes(s.status)
      ) {
        seenAgencyFolio.add(s.apiAgencyFolioId);
      }
      return {
      stayId: s.id,
      confirmationNo: s.confirmationNo,
      status: s.status,
      guestName: s.guestName,
      roomNumber: s.roomNumber,
      checkIn: s.checkIn,
      checkOut: s.checkOut,
      adults: s.adults ?? 1,
      children: s.children ?? 0,
      bags: s.luggage?.count ?? 0,
      groupId: s.groupId,
      groupName: s.groupName,
      agencyName: s.agencyName,
      masterBalance: sharedSeen ? 0 : folioBalance(s, "master"),
      personalBalance: folioBalance(s, "personal"),
      notes: s.notes?.trim() ?? "",
      };
    }),
  });
}

/** Opens the pack in a print window. Returns false when the browser blocked the pop-up. */
export function openDeparturePackPrint(pack: DeparturePack, hotelName: string): boolean {
  const html = renderDeparturePackHtml(pack, hotelName);
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return w != null;
}
