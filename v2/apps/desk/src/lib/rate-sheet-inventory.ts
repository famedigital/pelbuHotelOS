/**
 * Tenant room-type registry for pickers (Fast Book, Rates, StayView).
 * Filled from `/v1/settings/snapshot` (codes + names) and the PUBLIC rate card
 * (EP peak double net). Nothing here is hotel-specific — an empty registry
 * means the property has not been commissioned yet.
 */
import type { Room, RoomTypeCode } from "./front-office-store";

export type RateSheetType = {
  /** Server room-type id (absent only for codes seen on the rack but not in the snapshot). */
  apiId?: string;
  code: RoomTypeCode;
  name: string;
  /** EP room net (excl. S.C.) from the PUBLIC card; 0 when no rate is set. */
  nightlyNet: number;
  sellable: boolean;
};

let tenantTypes: RateSheetType[] = [];
const listeners = new Set<() => void>();

/** Exact legacy import aliases (Innora / rack sheets) → stored DB codes. No substring guessing. */
const TYPE_ALIASES: Record<string, RoomTypeCode> = {
  "DLX-K": "deluxe_king",
  "DLX-T": "deluxe_twin",
  "VAL-K": "deluxe_king",
  "VAL-T": "deluxe_twin",
  "EXE-K": "suite",
  "EXE-T": "suite",
  "d&g": "driver_guide",
  d_g: "driver_guide",
  "Driver & Guide": "driver_guide",
};

export function normalizeRoomTypeCode(code: string | null | undefined): RoomTypeCode {
  const raw = String(code ?? "").trim();
  if (!raw) return "";
  return TYPE_ALIASES[raw] ?? raw;
}

export function isSellableRoomType(code: string | null | undefined): boolean {
  const n = normalizeRoomTypeCode(code).toLowerCase();
  return n !== "" && n !== "driver_guide" && !n.includes("guide");
}

/** Replace the registry for the hydrated property (names from snapshot). */
export function setTenantRoomTypes(types: { id?: string; code: string; name: string }[]): void {
  const prevNet = new Map(tenantTypes.map((t) => [t.code, t.nightlyNet]));
  tenantTypes = types.map((t) => {
    const code = normalizeRoomTypeCode(t.code);
    return {
      apiId: t.id,
      code,
      name: t.name.trim() || code,
      nightlyNet: prevNet.get(code) ?? 0,
      sellable: isSellableRoomType(code),
    };
  });
  for (const fn of listeners) fn();
}

/** Apply PUBLIC card EP nets by type code. */
export function setTenantRoomTypeNets(netByCode: Map<string, number>): void {
  tenantTypes = tenantTypes.map((t) => ({ ...t, nightlyNet: netByCode.get(t.code) ?? t.nightlyNet }));
  for (const fn of listeners) fn();
}

export function clearTenantRoomTypes(): void {
  tenantTypes = [];
  for (const fn of listeners) fn();
}

export function tenantRoomTypes(): RateSheetType[] {
  return tenantTypes;
}

export function subscribeTenantRoomTypes(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function rateSheetTypeMeta(code: string | null | undefined): RateSheetType {
  const n = normalizeRoomTypeCode(code);
  return (
    tenantTypes.find((t) => t.code === n) ?? {
      code: n,
      name: n || "Room",
      nightlyNet: 0,
      sellable: isSellableRoomType(n),
    }
  );
}

/** Fast Book / Rates picker: tenant registry order, then any extra sellable codes on the rack. */
export function sellableTypeOptionsFromRooms(
  rooms: Room[],
): { code: RoomTypeCode; name: string; nightlyNet: number; freeCount: number; totalCount: number }[] {
  const byCode = new Map<
    string,
    { code: RoomTypeCode; name: string; nightlyNet: number; freeCount: number; totalCount: number }
  >();

  for (const t of tenantTypes.filter((x) => x.sellable)) {
    byCode.set(t.code, { code: t.code, name: t.name, nightlyNet: t.nightlyNet, freeCount: 0, totalCount: 0 });
  }

  for (const room of rooms) {
    const code = normalizeRoomTypeCode(room.typeCode);
    if (!isSellableRoomType(code)) continue;
    const meta = rateSheetTypeMeta(code);
    const row = byCode.get(code) ?? {
      code,
      name: room.typeName || meta.name,
      nightlyNet: meta.nightlyNet,
      freeCount: 0,
      totalCount: 0,
    };
    row.totalCount += 1;
    if (room.hkStatus === "clean" || room.hkStatus === "inspected") {
      row.freeCount += 1;
    }
    if (!row.name || row.name === code) row.name = room.typeName || meta.name;
    byCode.set(code, row);
  }

  return [...byCode.values()];
}
