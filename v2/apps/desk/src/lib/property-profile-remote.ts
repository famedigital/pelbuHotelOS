/**
 * Settings → server. Property profile, fiscal rates, room types and rooms are
 * written through Fastify commands; local state only changes after the ACK.
 */
import { DEFAULT_GST_RATE } from "@hos-v2/domain";
import { newIdempotencyKey, runCommandRaw, sessionPropertyId } from "./api";
import { useFrontOfficeStore } from "./front-office-store";
import { useSettingsStore, type PropertyPrintProfile } from "./settings-store";

type Result = { ok: true } | { ok: false; error: string };

type UpdatePropertyAck = {
  id: string;
  name: string;
  scRate: number;
  gstRate: number;
  gstEnabled: boolean;
  profile: PropertyPrintProfile | null;
};

function requireProperty(): string | null {
  return sessionPropertyId() || null;
}

/** Save hotel identity, print profile, bank details and tax switches in one command. */
export async function savePropertySettings(): Promise<Result> {
  const propertyId = requireProperty();
  if (!propertyId) return { ok: false, error: "No active property selected" };
  const s = useSettingsStore.getState();
  if (!s.hotelName.trim()) return { ok: false, error: "Hotel name is required" };
  const email = s.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Email is not valid" };
  }
  const logoUrl = s.logoUrl.trim();
  if (logoUrl && !/^https?:\/\//i.test(logoUrl) && !logoUrl.startsWith("/v1/brand/logo/")) {
    return { ok: false, error: "Upload a logo or use an https:// image link" };
  }
  const res = await runCommandRaw<UpdatePropertyAck>("settings.updateProperty", {
    propertyId,
    name: s.hotelName.trim(),
    scRate: s.scEnabled ? s.scRate : 0,
    gstRate: s.bstEnabled ? DEFAULT_GST_RATE : 0,
    gstEnabled: s.bstEnabled,
    checkInTime: s.checkInTime,
    checkOutTime: s.checkOutTime,
    profile: {
      tpn: s.tpn.trim(),
      tradeLicense: s.tradeLicense.trim(),
      dzongkhag: s.dzongkhag,
      address: s.address.trim(),
      phone: s.phone.trim(),
      email,
      logoUrl,
      invoiceFooter: s.invoiceFooter.trim(),
      bankName: s.bankName.trim(),
      bankAccount: s.bnbAccountNo.trim(),
      mbobAccount: s.mbobAccount.trim(),
      dotStars: s.dotStars >= 1 && s.dotStars <= 5 ? Math.round(s.dotStars) : null,
    },
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return res;
  useSettingsStore.getState().applyServerSnapshot(propertyId, {
    property: {
      id: res.data.id,
      name: res.data.name,
      scRate: res.data.scRate,
      gstRate: res.data.gstRate,
      gstEnabled: res.data.gstEnabled,
    },
    profile: res.data.profile,
  });
  return { ok: true };
}

async function rehydrateInventory(): Promise<Result> {
  const res = await useFrontOfficeStore.getState().hydrateFromApi();
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export async function addRoomTypeRemote(input: {
  code: string;
  name: string;
  baseOccupancy: number;
}): Promise<Result> {
  const propertyId = requireProperty();
  if (!propertyId) return { ok: false, error: "No active property selected" };
  const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 32);
  const name = input.name.trim();
  if (!code || !name) return { ok: false, error: "Code and name are required" };
  const res = await runCommandRaw<{ id: string }>("settings.upsertRoomType", {
    propertyId,
    code,
    name,
    baseOccupancy: Math.max(1, Math.round(input.baseOccupancy)),
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return res;
  return rehydrateInventory();
}

export async function addRoomRemote(input: {
  number: string;
  floorLabel: string;
  roomTypeId: string;
}): Promise<Result> {
  const propertyId = requireProperty();
  if (!propertyId) return { ok: false, error: "No active property selected" };
  const number = input.number.trim();
  if (!number) return { ok: false, error: "Room number is required" };
  if (!input.roomTypeId) return { ok: false, error: "Pick a room category" };
  if (useSettingsStore.getState().rooms.some((r) => r.number === number)) {
    return { ok: false, error: `Room ${number} already exists` };
  }
  const res = await runCommandRaw<{ id: string }>("settings.createRoom", {
    propertyId,
    roomTypeId: input.roomTypeId,
    number,
    floor: input.floorLabel.trim() || undefined,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return res;
  return rehydrateInventory();
}

/** Rename a room or move it to another floor; bookings keep their link to the room. */
export async function updateRoomRemote(input: {
  roomId: string;
  number: string;
  floorLabel: string;
}): Promise<Result> {
  const propertyId = requireProperty();
  if (!propertyId) return { ok: false, error: "No active property selected" };
  const number = input.number.trim();
  if (!number) return { ok: false, error: "Room number is required" };
  if (!/^[A-Za-z0-9][A-Za-z0-9 ./-]*$/.test(number) || number.length > 20) {
    return { ok: false, error: "Use letters, digits, space, dot, slash or dash (max 20)" };
  }
  if (useSettingsStore.getState().rooms.some((r) => r.number === number && r.id !== input.roomId)) {
    return { ok: false, error: `Room ${number} already exists` };
  }
  const floor = input.floorLabel.trim();
  const res = await runCommandRaw<{ id: string; number: string; floor: string | null }>(
    "settings.updateRoom",
    {
      propertyId,
      roomId: input.roomId,
      number,
      floor: floor && floor !== "—" ? floor : null,
      idempotencyKey: newIdempotencyKey(),
    },
  );
  if (!res.ok) return res;
  return rehydrateInventory();
}
