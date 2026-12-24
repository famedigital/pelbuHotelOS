import {
  folioBalance,
  folioTotals,
  nightsBetween,
  roomTypeNameForStay,
  type FolioStream,
  type Room,
  type Stay,
} from "./front-office-store";
import type { PunatshangchuStaySlice } from "./punatshangchu-invoice";

export function punaSliceFromStay(
  stay: Stay,
  stream: FolioStream,
  rooms: Room[],
): PunatshangchuStaySlice {
  const totals = folioTotals(stay, stream);
  return {
    confirmationNo: stay.confirmationNo,
    folioNo: stay.folioNo,
    roomNumber: stay.roomNumber,
    roomsCount: stay.roomsCount,
    source: stay.source,
    agencyName: stay.agencyName,
    typeName: roomTypeNameForStay(rooms, stay),
    nights: nightsBetween(stay.checkIn, stay.checkOut),
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    stream,
    balance: folioBalance(stay, stream),
    paid: totals.paid,
    lines: stay.folioLines,
  };
}
