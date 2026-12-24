import { nightsBetween, type GroupMeta, type Stay } from "./front-office-store";
import { withOccupancyLabel } from "./stay-occupancy";
import { openRegistrationCardPrint, type RegCardHotel } from "./registration-card-print";
import { useSettingsStore } from "./settings-store";

function join(...parts: (string | null | undefined)[]): string {
  return parts.map((p) => p?.trim()).filter(Boolean).join(" · ");
}

/** Builds the reservation's registration card from the stay + group meta and opens it for print. */
export function printRegistrationCardForStay(
  stay: Stay,
  groupMeta: Record<string, GroupMeta>,
): boolean {
  const s = useSettingsStore.getState();
  const hotel: RegCardHotel = {
    name: s.hotelName,
    address: s.address,
    phone: s.phone,
    email: s.email,
    logoUrl: s.logoUrl,
    tpn: s.tpn,
    checkInTime: s.checkInTime,
    checkOutTime: s.checkOutTime,
  };
  const meta = stay.groupId ? groupMeta[stay.groupId] : undefined;
  const lg = stay.logistics;
  const agencyName = (lg?.agencyName || stay.agencyName || meta?.agencyName)?.trim() || null;
  return openRegistrationCardPrint({
    hotel,
    confirmationNo: stay.confirmationNo,
    guestName: stay.guestName,
    guestPhone: stay.guestPhone,
    guestEmail: stay.guestEmail,
    nationality: stay.nationality,
    passportOrCid: /^PARTY/i.test(stay.passportOrCid) ? "" : stay.passportOrCid,
    roomNumber: stay.roomNumber,
    roomType: withOccupancyLabel(stay.typeCode, stay.adults),
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    nights: nightsBetween(stay.checkIn, stay.checkOut),
    adults: stay.adults ?? 1,
    children: stay.children ?? 0,
    mealPlan: stay.mealPlan,
    companions: (stay.companions ?? []).map((c) => ({
      name: c.name,
      passportOrCid: c.passportOrCid ?? "",
      nationality: c.nationality ?? "",
    })),
    agencyName,
    groupName: stay.groupName?.trim() || meta?.name?.trim() || null,
    guide: join(lg?.guideName || meta?.guideName, lg?.guidePhone || meta?.guidePhone),
    driver: join(lg?.driverName || meta?.driverName, lg?.vehiclePlate || meta?.vehicleNo),
    arrival: join(lg?.arrivalTime, lg?.arrivalFlight),
    departure: join(lg?.departureTime, lg?.departureFlight),
    agencyBilled: Boolean(agencyName) && (meta?.billingRule ?? "agency_room_meals") === "agency_room_meals",
    printedAt: new Date(),
  });
}
