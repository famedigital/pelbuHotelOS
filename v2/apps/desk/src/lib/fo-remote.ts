/**
 * FO board ↔ Fastify commands. Zustand is a cache; money/inventory mutations
 * sync through idempotent commands (memory store today, Postgres when DATABASE_URL).
 */
import { isFolioChargeKind, type SettlementChannel } from "@hos-v2/domain";
import {
  API_BASE,
  apiGet,
  newIdempotencyKey,
  runCommand,
  runCommandRaw,
  sessionBearer,
  sessionPropertyId,
} from "./api";
import { stableUuid } from "./stable-key";
import { billingModeFromNotes, isStayBillingMode, type StayBillingMode } from "./billing-mode";
import type { StayLogistics } from "./stay-logistics-remote";
import type {
  BookingSource,
  BookingStatus,
  HkStatus,
  MealPlan,
  Room,
  RoomTypeCode,
  Stay,
} from "./front-office-store";
import { propertyTaxBreakdown } from "./property-tax-policy";
import {
  normalizeRoomTypeCode,
  rateSheetTypeMeta,
  setTenantRoomTypes,
} from "./rate-sheet-inventory";
import { useSettingsStore, type SettingsSnapshot } from "./settings-store";

const SOURCE_MAP: Record<BookingSource, "desk" | "agent_portal" | "web" | "ota" | "channel"> = {
  direct: "desk",
  walk_in: "desk",
  agent: "agent_portal",
  ota: "ota",
};

/**
 * Postgres ids for the hydrated property, keyed by room number / type code.
 * Rebuilt from every snapshot — ids are always server-generated, never derived.
 */
const apiRoomIdByNumber = new Map<string, string>();
const apiRoomTypeIdByCode = new Map<string, string>();
const typeCodeByApiRoomTypeId = new Map<string, string>();

function rememberInventory(
  rooms: { id: string; number: string }[],
  roomTypes: { id: string; code: string }[],
): void {
  apiRoomIdByNumber.clear();
  apiRoomTypeIdByCode.clear();
  typeCodeByApiRoomTypeId.clear();
  for (const r of rooms) apiRoomIdByNumber.set(r.number, r.id);
  for (const t of roomTypes) {
    const code = normalizeRoomTypeCode(t.code);
    apiRoomTypeIdByCode.set(code, t.id);
    typeCodeByApiRoomTypeId.set(t.id, code);
  }
}

function deskRoomNumber(deskRoomId: string): string {
  return deskRoomId.replace(/^rm-/i, "").trim();
}

/** Server room id for a desk rack id (`rm-<number>`), from the last hydrate. */
export function deskRoomToApiId(deskRoomId: string): string | null {
  return apiRoomIdByNumber.get(deskRoomNumber(deskRoomId)) ?? null;
}

/** Server room-type id for a type code on the hydrated property. */
export function apiRoomTypeIdForCode(code: string): string | null {
  return apiRoomTypeIdByCode.get(normalizeRoomTypeCode(code)) ?? null;
}

async function refreshInventoryIds(): Promise<void> {
  const propertyId = sessionPropertyId();
  const snap = await apiGet<{
    ok: boolean;
    rooms: { id: string; number: string }[];
    roomTypes: { id: string; code: string }[];
  }>(`/v1/settings/snapshot?propertyId=${propertyId}`);
  rememberInventory(snap.rooms ?? [], snap.roomTypes ?? []);
}

/** Resolve live Postgres room UUID by desk `rm-404` → room number lookup. */
async function resolveApiRoomId(deskRoomId: string): Promise<string | null> {
  const known = deskRoomToApiId(deskRoomId);
  if (known) return known;
  try {
    await refreshInventoryIds();
  } catch (err) {
    console.error("[fo-remote] resolveApiRoomId snapshot failed", err);
    return null;
  }
  return deskRoomToApiId(deskRoomId);
}

export function apiIdToDeskRoomId(
  apiRoomId: string,
  rooms: Room[],
  apiRooms?: { id: string; number: string }[],
): string | null {
  const api = apiRooms?.find((r) => r.id === apiRoomId);
  const number =
    api?.number ??
    [...apiRoomIdByNumber.entries()].find(([, id]) => id === apiRoomId)?.[0];
  if (!number) return null;
  return rooms.find((r) => r.number === number)?.id ?? null;
}

async function ensureRoomType(typeCode: RoomTypeCode): Promise<string | null> {
  const code = normalizeRoomTypeCode(typeCode);
  if (!code) return null;
  const known = apiRoomTypeIdForCode(code);
  if (known) return known;
  try {
    await refreshInventoryIds();
  } catch (err) {
    console.error("[fo-remote] snapshot roomTypes lookup failed", err);
  }
  const hit = apiRoomTypeIdForCode(code);
  if (hit) return hit;
  const res = await runCommand<{ id: string }>("settings.upsertRoomType", {
    code,
    name: rateSheetTypeMeta(code).name,
    baseOccupancy: 2,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) {
    console.error("[fo-remote] upsertRoomType failed", res.error);
    return null;
  }
  apiRoomTypeIdByCode.set(code, res.data.id);
  typeCodeByApiRoomTypeId.set(res.data.id, code);
  return res.data.id;
}

export async function ensureInventoryRemote(
  rooms: Room[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const missing = rooms.filter((r) => !deskRoomToApiId(r.id));
  if (missing.length === 0) return { ok: true };
  const typeIds = new Map<RoomTypeCode, string>();
  for (const code of new Set(missing.map((r) => r.typeCode))) {
    const id = await ensureRoomType(code);
    if (!id) return { ok: false, error: `ROOM_TYPE_SYNC_FAILED:${code}` };
    typeIds.set(code, id);
  }
  for (const room of missing) {
    if (deskRoomToApiId(room.id)) continue;
    const res = await runCommand<{ id: string }>("settings.createRoom", {
      roomTypeId: typeIds.get(room.typeCode),
      number: room.number,
      floor: String(room.floor),
      idempotencyKey: newIdempotencyKey(),
    });
    if (!res.ok) {
      console.error("[fo-remote] createRoom failed", room.number, res.error);
      return { ok: false, error: `Room ${room.number}: ${res.error}` };
    }
    apiRoomIdByNumber.set(room.number, res.data.id);
  }
  return { ok: true };
}

export async function syncCreateReservationRemote(input: {
  stayId: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  typeCode: RoomTypeCode;
  mealPlan: MealPlan;
  source: BookingSource;
  asHold?: boolean;
  /** Negotiated EP room net — persisted on booking_lines. */
  nightlyNet?: number | null;
  /** Shared tour / multi-room party id (UUID). */
  groupId?: string | null;
  /** Tour operator label for partner portal hydrate. */
  agencyName?: string | null;
  /** v2.agents id — wins over agencyName so same-name agencies cannot be mis-billed. */
  agentId?: string | null;
  adults?: number | null;
  children?: number | null;
}): Promise<
  | {
      ok: true;
      bookingId: string;
      lineId: string;
      confirmationNo: string;
      folioId: string;
      agencyFolioId?: string;
      guestId?: string;
    }
  | { ok: false; error: string }
> {
  const roomTypeId = await ensureRoomType(input.typeCode);
  if (!roomTypeId) return { ok: false, error: "ROOM_TYPE_SYNC_FAILED" };

  const created = await runCommand<{
    bookingId: string;
    lineId: string;
    confirmationNo: string;
    folioId: string;
    agencyFolioId?: string;
    guestId?: string;
  }>("reservations.createReservation", {
    guestName: input.guestName,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    roomTypeId,
    mealPlan: input.mealPlan,
    source: SOURCE_MAP[input.source],
    confirm: !input.asHold,
    idempotencyKey: input.stayId,
    ...(input.nightlyNet != null &&
    Number.isFinite(input.nightlyNet) &&
    input.nightlyNet >= 0
      ? { nightlyNet: input.nightlyNet }
      : {}),
    ...(input.groupId && isApiUuid(input.groupId) ? { groupId: input.groupId } : {}),
    ...(input.agencyName?.trim() ? { agencyName: input.agencyName.trim() } : {}),
    ...(input.agentId && isApiUuid(input.agentId) ? { agentId: input.agentId } : {}),
    ...(input.adults != null && Number.isFinite(input.adults)
      ? { adults: Math.max(0, Math.floor(input.adults)) }
      : {}),
    ...(input.children != null && Number.isFinite(input.children)
      ? { children: Math.max(0, Math.floor(input.children)) }
      : {}),
  });
  if (!created.ok) return { ok: false, error: created.error };
  return {
    ok: true,
    bookingId: created.data.bookingId,
    lineId: created.data.lineId,
    confirmationNo: created.data.confirmationNo,
    folioId: created.data.folioId,
    agencyFolioId: created.data.agencyFolioId,
    guestId: created.data.guestId,
  };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isApiUuid(id: string | undefined | null): id is string {
  return Boolean(id && UUID_RE.test(id));
}

export type FinanceChargeAck = {
  id: string;
  description: string;
  netAmount: number;
  scAmount: number;
  gstAmount: number;
  totalAmount: number;
  kind: string;
  stream?: string;
  postedAt?: string;
  balance: number;
  payerType?: "guest" | "agent";
};

export type FinancePaymentAck = {
  paymentId: string;
  amount: number;
  method: string;
  balance: number;
  description: string;
  totalAmount: number;
  netAmount: number;
  scAmount: number;
  gstAmount: number;
  kind: string;
  postedAt?: string;
  payerType?: "guest" | "agent";
};

export async function syncEnsureAgencyFolioRemote(
  bookingId: string,
): Promise<
  | { ok: true; agencyFolioId: string; created: boolean }
  | { ok: false; error: string }
> {
  if (!isApiUuid(bookingId)) {
    return { ok: false, error: "API_BOOKING_REQUIRED" };
  }
  const res = await runCommand<{ agencyFolioId: string; created: boolean }>(
    "reservations.ensureAgencyFolio",
    {
      bookingId,
      idempotencyKey: commandIdempotencyKey("agency-folio", bookingId),
    },
  );
  if (!res.ok) return { ok: false, error: res.error };
  return {
    ok: true,
    agencyFolioId: res.data.agencyFolioId,
    created: res.data.created,
  };
}

export async function syncPostChargeRemote(input: {
  folioId: string;
  description: string;
  netAmount: number;
  kind: string;
  stream?: "master" | "personal";
  /** Stay night (YYYY-MM-DD) for revenue and occupancy reports. */
  serviceDate?: string;
  idempotencyKey?: string;
}): Promise<{ ok: true; data: FinanceChargeAck } | { ok: false; error: string }> {
  if (!isApiUuid(input.folioId)) {
    return { ok: false, error: "API_FOLIO_REQUIRED" };
  }
  const res = await runCommand<FinanceChargeAck>("finance.postCharge", {
    folioId: input.folioId,
    description: input.description,
    netAmount: input.netAmount,
    kind: input.kind,
    stream: input.stream,
    serviceDate: input.serviceDate,
    idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

export async function syncPostPaymentRemote(input: {
  folioId: string;
  amount: number;
  method: "cash" | "card" | "mbob" | "bank" | "agent_credit" | "rma_qr" | "city_ledger";
  idempotencyKey?: string;
}): Promise<{ ok: true; data: FinancePaymentAck } | { ok: false; error: string }> {
  if (!isApiUuid(input.folioId)) {
    return { ok: false, error: "API_FOLIO_REQUIRED" };
  }
  const method =
    input.method === "rma_qr"
      ? "mbob"
      : input.method === "city_ledger"
        ? "agent_credit"
        : input.method;
  const res = await runCommand<FinancePaymentAck>("finance.postPayment", {
    folioId: input.folioId,
    amount: input.amount,
    method,
    idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

export type AgencyLineAck = {
  id: string;
  folioId: string;
  kind: string;
  description: string;
  netAmount: number;
  scAmount: number;
  gstAmount: number;
  totalAmount: number;
  postedAt: string;
};

export type FolioTaxPolicyState = {
  scExempt: boolean;
  gstExempt: boolean;
  tdsApplies: boolean;
};

export async function fetchFolioTaxPoliciesRemote(folioIds: string[]): Promise<
  | {
      ok: true;
      data: {
        lockedBy: string | null;
        folios: { folioId: string; policy: FolioTaxPolicyState; drift: number }[];
      };
    }
  | { ok: false; error: string }
> {
  const ids = folioIds.filter((id) => isApiUuid(id));
  if (ids.length === 0) return { ok: false, error: "API_FOLIO_REQUIRED" };
  return runCommandRaw("finance.getFolioTaxPolicies", { folioIds: ids });
}

export async function syncSetFolioTaxPolicyRemote(input: {
  folioIds: string[];
  policy: FolioTaxPolicyState;
  reason: string;
  idempotencyKey: string;
}): Promise<
  | {
      ok: true;
      data: {
        policy: FolioTaxPolicyState;
        folios: { folioId: string; line: AgencyLineAck | null; balance: number }[];
      };
    }
  | { ok: false; error: string }
> {
  const ids = input.folioIds.filter((id) => isApiUuid(id));
  if (ids.length === 0) return { ok: false, error: "API_FOLIO_REQUIRED" };
  return runCommandRaw("finance.setFolioTaxPolicy", {
    folioIds: ids,
    scExempt: input.policy.scExempt,
    gstExempt: input.policy.gstExempt,
    tdsApplies: input.policy.tdsApplies,
    reason: input.reason,
    idempotencyKey: input.idempotencyKey,
  });
}

export async function syncBulkAgentSettlementRemote(input: {
  agentName: string;
  channel: SettlementChannel;
  referenceNo: string | null;
  receivedDate: string;
  cashReceived: number;
  tdsAmount: number;
  notes: string | null;
  allocations: { folioId: string; amount: number }[];
  idempotencyKey: string;
}): Promise<
  | {
      ok: true;
      data: {
        settlementId: string;
        total: number;
        cashReceived: number;
        tdsAmount: number;
        folios: { folioId: string; lines: AgencyLineAck[]; balance: number }[];
      };
    }
  | { ok: false; error: string }
> {
  if (input.allocations.some((a) => !isApiUuid(a.folioId))) {
    return { ok: false, error: "API_FOLIO_REQUIRED" };
  }
  return runCommandRaw("finance.bulkAgentSettlement", { ...input });
}

export async function syncVoidLineRemote(input: {
  folioId: string;
  lineId: string;
  reason: string;
  /** Required unless the server already reversed this line (undo check-in / shorten stay replay). */
  managerPin?: string;
}): Promise<
  | {
      ok: true;
      data: {
        reversalId: string;
        originalLineId: string;
        balance: number;
        description: string;
        totalAmount: number;
        netAmount: number;
        kind: string;
        postedAt?: string;
      };
    }
  | { ok: false; error: string }
> {
  if (!isApiUuid(input.folioId) || !isApiUuid(input.lineId)) {
    return { ok: false, error: "API_FOLIO_LINE_REQUIRED" };
  }
  const res = await runCommand<{
    reversalId: string;
    originalLineId: string;
    balance: number;
    description: string;
    totalAmount: number;
    netAmount: number;
    kind: string;
    postedAt?: string;
  }>("finance.voidLineWithReversal", {
    folioId: input.folioId,
    lineId: input.lineId,
    reason: input.reason,
    ...(input.managerPin ? { managerPin: input.managerPin } : {}),
    idempotencyKey: commandIdempotencyKey(
      "void",
      input.folioId,
      input.lineId,
      input.reason,
    ),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

export type RebillNightInput = {
  date: string;
  mealPlan: MealPlan;
  nightlyNet: number;
  mealNet: number;
  extraBed?: boolean;
  extraBedNet?: number;
  focReason?: string;
  roomTypeId?: string;
};

export type RebillLineAck = {
  id: string;
  folioId: string;
  kind: string;
  description: string;
  netAmount: number;
  scAmount: number;
  gstAmount: number;
  totalAmount: number;
  stream: "master" | "personal";
  serviceDate: string | null;
};

export type RebillNightsAck = {
  bookingId: string;
  bookingLineId: string;
  changedDates: string[];
  reversed: (RebillLineAck & { originalLineId: string })[];
  posted: RebillLineAck[];
  balances: { folioId: string; balance: number }[];
  dailyPlans: { date: string; mealPlan: MealPlan; nightlyNet: number; extraBed?: boolean; focReason?: string }[];
  checkOut: string;
};

/** Atomic per-night rebill on the server (only changed nights are reversed + reposted). */
export async function syncRebillNightsRemote(input: {
  bookingId: string;
  reason: string;
  nights: RebillNightInput[];
  idempotencyKey: string;
}): Promise<{ ok: true; data: RebillNightsAck } | { ok: false; error: string }> {
  if (!isApiUuid(input.bookingId)) return { ok: false, error: "BOOKING_ID_REQUIRED" };
  const res = await runCommand<RebillNightsAck>("stay.rebillNights", {
    bookingId: input.bookingId,
    reason: input.reason,
    nights: input.nights,
    idempotencyKey: input.idempotencyKey,
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

/** Leave early: check-out → today, unused nights reversed, optional fee — one server transaction. */
export async function syncEarlyDepartureRemote(input: {
  bookingId: string;
  reason: string;
  nights: RebillNightInput[];
  feeNet: number;
  idempotencyKey: string;
}): Promise<{ ok: true; data: RebillNightsAck } | { ok: false; error: string }> {
  if (!isApiUuid(input.bookingId)) return { ok: false, error: "BOOKING_ID_REQUIRED" };
  const res = await runCommand<RebillNightsAck>("reservations.earlyDeparture", {
    bookingId: input.bookingId,
    reason: input.reason,
    nights: input.nights,
    feeNet: input.feeNet,
    idempotencyKey: input.idempotencyKey,
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

/** Solo booking joins an existing party group (add a room to the party). */
export async function syncJoinGroupRemote(input: {
  bookingId: string;
  groupId: string;
}): Promise<{ ok: true; groupName: string } | { ok: false; error: string }> {
  if (!isApiUuid(input.bookingId) || !isApiUuid(input.groupId)) {
    return { ok: false, error: "BOOKING_OR_GROUP_ID_REQUIRED" };
  }
  const res = await runCommand<{ groupName: string }>("reservations.joinGroup", {
    bookingId: input.bookingId,
    groupId: input.groupId,
    idempotencyKey: commandIdempotencyKey("join-group", input.bookingId, input.groupId),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, groupName: res.data.groupName };
}

export async function syncCheckoutGateRemote(
  apiBookingId: string,
): Promise<{ ok: true; cleared: boolean } | { ok: false; error: string }> {
  if (!isApiUuid(apiBookingId)) {
    return { ok: false, error: "API_BOOKING_REQUIRED" };
  }
  const res = await runCommand<{ cleared: boolean }>("stay.assertCheckoutGate", {
    bookingId: apiBookingId,
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, cleared: Boolean(res.data.cleared) };
}

export async function syncHoldRoomRemote(input: {
  deskRoomId: string;
  stayDates: string[];
  holdToken: string;
  bookingLineId?: string;
}): Promise<{ ok: true; expiresAt: string; roomNumber: string } | { ok: false; error: string }> {
  const roomId = await resolveApiRoomId(input.deskRoomId);
  if (!roomId) return { ok: false, error: `Room not found for ${input.deskRoomId}` };
  const res = await runCommand<{ expiresAt: string; roomNumber: string }>("stayview.holdRoom", {
    roomId,
    stayDates: input.stayDates,
    holdToken: input.holdToken,
    ...(input.bookingLineId ? { bookingLineId: input.bookingLineId } : {}),
    idempotencyKey: crypto.randomUUID(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, expiresAt: res.data.expiresAt, roomNumber: res.data.roomNumber };
}

export async function syncReleaseRoomHoldRemote(
  holdToken: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await runCommand<{ released: number }>("stayview.releaseRoomHold", {
    holdToken,
    idempotencyKey: crypto.randomUUID(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function syncAssignRoomRemote(input: {
  bookingLineId: string;
  deskRoomId: string;
  mode?: "assign" | "upgrade" | "move";
  reason?: string;
  dirtyOverridePin?: string;
  /** Move from this night only; earlier nights keep their room. */
  fromDate?: string;
  /** Desk session hold that owns this room-night, when the picker already held it. */
  holdToken?: string;
}): Promise<
  | { ok: true; roomNumber: string; mode: string; fromDate: string | null }
  | { ok: false; error: string }
> {
  const mode = input.mode ?? "assign";
  const roomId = await resolveApiRoomId(input.deskRoomId);
  if (!roomId) {
    return { ok: false, error: `Room not found for ${input.deskRoomId}` };
  }
  const res = await runCommand<{ roomNumber: string; mode: string; fromDate?: string }>(
    "stayview.assignRooms",
    {
      bookingLineId: input.bookingLineId,
      roomId,
      mode,
      reason: input.reason,
      dirtyOverridePin: input.dirtyOverridePin,
      ...(input.fromDate ? { fromDate: input.fromDate } : {}),
      ...(input.holdToken ? { holdToken: input.holdToken } : {}),
      idempotencyKey: commandIdempotencyKey(
        "assign",
        input.bookingLineId,
        roomId,
        mode,
        input.reason ?? "",
        input.dirtyOverridePin ? "dirty" : "clean",
        input.fromDate ?? "",
        input.holdToken ?? "",
      ),
    },
  );
  if (!res.ok) return { ok: false, error: res.error };
  return {
    ok: true,
    roomNumber: res.data.roomNumber,
    mode: res.data.mode,
    fromDate: res.data.fromDate ?? null,
  };
}

export async function syncGuestIdentityRemote(input: {
  guestId?: string | null;
  fullName: string;
  passportOrCid: string;
  nationality?: string;
}): Promise<
  | { ok: true; guestId: string }
  | { ok: false; error: string }
> {
  const res = await runCommand<{ id: string }>("guests.upsert", {
    guestId: input.guestId && isApiUuid(input.guestId) ? input.guestId : undefined,
    fullName: input.fullName,
    passportOrCid: input.passportOrCid,
    nationality: input.nationality,
    idempotencyKey: commandIdempotencyKey(
      "guest-id",
      input.guestId ?? input.fullName,
      input.passportOrCid,
    ),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, guestId: res.data.id };
}

/** Hash string parts into a stable UUID (v4-shaped) for idempotency. */
export function commandIdempotencyKey(...parts: string[]): string {
  return stableUuid(`cmd:${parts.join(":")}`);
}

/**
 * Deterministic UUID for per-night package / extension charges (retry-safe).
 * Include netCents when rate can change so a rebuild posts a new line after void.
 */
export function folioNightIdempotencyKey(
  bookingId: string,
  kind: "room" | "fb" | "extra",
  stayDate: string,
  netCents = 0,
): string {
  return stableUuid(`night:${bookingId}:${kind}:${stayDate}:${netCents}`);
}

export async function syncChangeDatesRemote(input: {
  bookingId: string;
  checkOut: string;
}): Promise<
  | {
      ok: true;
      data: {
        checkOut: string;
        addedNights: string[];
        removedNights: string[];
        nightlyNet: number;
        mealPlan: string;
      };
    }
  | { ok: false; error: string }
> {
  if (!isApiUuid(input.bookingId)) {
    return { ok: false, error: "API_BOOKING_REQUIRED" };
  }
  const res = await runCommand<{
    checkOut: string;
    addedNights: string[];
    removedNights: string[];
    nightlyNet: number;
    mealPlan: string;
  }>("stayview.changeDates", {
    bookingId: input.bookingId,
    checkOut: input.checkOut,
    idempotencyKey: commandIdempotencyKey("dates", input.bookingId, input.checkOut),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

export async function syncBlockRoomRemote(input: {
  deskRoomId: string;
  fromDate: string;
  toDate: string;
  blockKind?: "ooo" | "oos" | "hold";
  reason: string;
}): Promise<
  | {
      ok: true;
      data: {
        id: string;
        roomId: string;
        blockKind: "ooo" | "oos" | "hold";
        fromDate: string;
        toDate: string;
        reason: string;
      };
    }
  | { ok: false; error: string }
> {
  const roomId = await resolveApiRoomId(input.deskRoomId);
  if (!roomId) return { ok: false, error: `Room not found for ${input.deskRoomId}` };
  const res = await runCommand<{
    id: string;
    roomId: string;
    blockKind: "ooo" | "oos" | "hold";
    fromDate: string;
    toDate: string;
    reason: string;
  }>("stayview.blockRoom", {
    roomId,
    fromDate: input.fromDate,
    toDate: input.toDate,
    blockKind: input.blockKind ?? "ooo",
    reason: input.reason,
    idempotencyKey: commandIdempotencyKey(
      "block",
      input.deskRoomId,
      input.fromDate,
      input.toDate,
      input.blockKind ?? "ooo",
      input.reason,
    ),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

export async function syncReleaseRoomBlockRemote(
  blockId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isApiUuid(blockId)) return { ok: false, error: "API_BLOCK_REQUIRED" };
  const res = await runCommand("stayview.releaseRoomBlock", {
    blockId,
    idempotencyKey: commandIdempotencyKey("release-block", blockId),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function syncCheckInRemote(
  apiBookingId: string,
  opts?: { dirtyOverridePin?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await runCommand("reservations.checkIn", {
    bookingId: apiBookingId,
    dirtyOverridePin: opts?.dirtyOverridePin,
    idempotencyKey: commandIdempotencyKey("checkin", apiBookingId),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function syncRevertCheckInRemote(
  apiBookingId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isApiUuid(apiBookingId)) {
    return { ok: false, error: "API_BOOKING_REQUIRED" };
  }
  const res = await runCommand("reservations.revertCheckIn", {
    bookingId: apiBookingId,
    idempotencyKey: commandIdempotencyKey("revert-checkin", apiBookingId),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function syncUpdateStayNotesRemote(
  apiBookingId: string,
  notes: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isApiUuid(apiBookingId)) {
    return { ok: false, error: "API_BOOKING_REQUIRED" };
  }
  const res = await runCommand("reservations.updateNotes", {
    bookingId: apiBookingId,
    notes,
    idempotencyKey: commandIdempotencyKey(
      "notes",
      apiBookingId,
      String(notes.length),
      notes.slice(0, 24),
    ),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function syncSetBillingModeRemote(
  apiBookingId: string,
  billingMode: StayBillingMode,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isApiUuid(apiBookingId)) {
    return { ok: false, error: "API_BOOKING_REQUIRED" };
  }
  const res = await runCommand<{
    bookingId: string;
    billingMode: string;
    notes: string | null;
  }>("reservations.setBillingMode", {
    bookingId: apiBookingId,
    billingMode,
    idempotencyKey: commandIdempotencyKey(
      "billing-mode",
      apiBookingId,
      billingMode,
    ),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export type GuestRosterRemoteAck = {
  bookingId: string;
  guestId: string;
  guestName: string;
  passportOrCid: string | null;
  nationality: string | null;
  companionName: string | null;
  companionPassportOrCid: string | null;
  companionNationality: string | null;
};

export async function syncUpdateGuestRosterRemote(input: {
  apiBookingId: string;
  guestName?: string;
  passportOrCid?: string;
  nationality?: string;
  companionName?: string | null;
  companionPassportOrCid?: string | null;
  companionNationality?: string | null;
}): Promise<
  { ok: true; data: GuestRosterRemoteAck } | { ok: false; error: string }
> {
  if (!isApiUuid(input.apiBookingId)) {
    return { ok: false, error: "API_BOOKING_REQUIRED" };
  }
  const companion = input.companionName?.trim() || "";
  const res = await runCommand<GuestRosterRemoteAck>(
    "reservations.updateGuestRoster",
    {
      bookingId: input.apiBookingId,
      guestName: input.guestName,
      passportOrCid: input.passportOrCid,
      nationality: input.nationality,
      companionName:
        input.companionName === undefined ? undefined : companion || null,
      companionPassportOrCid:
        input.companionPassportOrCid === undefined
          ? undefined
          : companion
            ? input.companionPassportOrCid?.trim() || null
            : null,
      companionNationality:
        input.companionNationality === undefined
          ? undefined
          : companion
            ? input.companionNationality?.trim() || null
            : null,
      idempotencyKey: commandIdempotencyKey(
        "roster",
        input.apiBookingId,
        input.guestName ?? "",
        input.passportOrCid ?? "",
        companion,
        input.companionPassportOrCid ?? "",
      ),
    },
  );
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

export async function syncCheckOutRemote(
  apiBookingId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await runCommand("reservations.checkOut", {
    bookingId: apiBookingId,
    idempotencyKey: commandIdempotencyKey("checkout", apiBookingId),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function syncConfirmHoldRemote(
  apiBookingId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await runCommand("reservations.confirm", {
    bookingId: apiBookingId,
    idempotencyKey: commandIdempotencyKey("confirm", apiBookingId),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function syncCancelRemote(
  apiBookingId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await runCommand("reservations.cancel", {
    bookingId: apiBookingId,
    idempotencyKey: commandIdempotencyKey("cancel", apiBookingId),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

/** Persist pre-CI negotiated rate / meal on booking_lines. */
export async function syncUpdateBookingLineRemote(input: {
  bookingId: string;
  lineId: string;
  nightlyNet?: number;
  mealPlan?: MealPlan;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isApiUuid(input.bookingId) || !isApiUuid(input.lineId)) {
    return { ok: false, error: "BOOKING_LINE_IDS_REQUIRED" };
  }
  const res = await runCommand("reservations.updateBookingLine", {
    bookingId: input.bookingId,
    lineId: input.lineId,
    ...(input.nightlyNet != null ? { nightlyNet: input.nightlyNet } : {}),
    ...(input.mealPlan != null ? { mealPlan: input.mealPlan } : {}),
    idempotencyKey: commandIdempotencyKey(
      "booking-line",
      input.lineId,
      String(input.nightlyNet ?? ""),
      input.mealPlan ?? "",
    ),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

/** Persist the per-night schedule (net · meal · extra bed) on the booking line so it survives refresh. */
export async function syncSaveDailyPlansRemote(input: {
  bookingId: string;
  lineId: string;
  dailyPlans: {
    date: string;
    nightlyNet: number;
    mealPlan: MealPlan;
    extraBed?: boolean;
    focReason?: string;
  }[];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isApiUuid(input.bookingId) || !isApiUuid(input.lineId)) {
    return { ok: false, error: "BOOKING_LINE_IDS_REQUIRED" };
  }
  if (input.dailyPlans.length === 0) return { ok: true };
  const token = sessionBearer();
  if (!token) return { ok: false, error: "Sign in required" };
  try {
    const res = await fetch(
      `${API_BASE}/v1/bookings/${encodeURIComponent(input.bookingId)}/lines/${encodeURIComponent(input.lineId)}/daily-plans`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          dailyPlans: input.dailyPlans.map((d) => ({
            date: d.date,
            mealPlan: d.mealPlan,
            nightlyNet: d.focReason ? 0 : Math.max(0, d.nightlyNet),
            extraBed: Boolean(d.extraBed),
            ...(d.focReason ? { focReason: d.focReason } : {}),
          })),
        }),
      },
    );
    if (res.ok) return { ok: true };
    let error = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) error = body.error;
    } catch (parseErr) {
      console.error("[fo-remote] daily-plans non-JSON error body", { status: res.status, parseErr });
    }
    console.error("[fo-remote] daily-plans save failed", { bookingId: input.bookingId, error });
    return { ok: false, error };
  } catch (err) {
    console.error("[fo-remote] daily-plans save unreachable", { bookingId: input.bookingId, err });
    return { ok: false, error: "API_UNREACHABLE" };
  }
}

/** Change a booking line's room category (pre-check-in); category must already exist at this hotel. */
export async function syncChangeRoomTypeRemote(input: {
  bookingId: string;
  lineId: string;
  typeCode: string;
}): Promise<{ ok: true; roomTypeId: string } | { ok: false; error: string }> {
  if (!isApiUuid(input.bookingId) || !isApiUuid(input.lineId)) {
    return { ok: false, error: "BOOKING_LINE_IDS_REQUIRED" };
  }
  let roomTypeId = apiRoomTypeIdForCode(input.typeCode);
  if (!roomTypeId) {
    try {
      await refreshInventoryIds();
    } catch (err) {
      console.error("[fo-remote] change room type snapshot failed", err);
      return { ok: false, error: "Could not load room categories — check connection" };
    }
    roomTypeId = apiRoomTypeIdForCode(input.typeCode);
  }
  if (!roomTypeId) return { ok: false, error: `Category ${input.typeCode} is not set up at this hotel` };
  const res = await runCommand("reservations.updateBookingLine", {
    bookingId: input.bookingId,
    lineId: input.lineId,
    roomTypeId,
    idempotencyKey: commandIdempotencyKey("booking-line-type", input.lineId, roomTypeId),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, roomTypeId };
}

export async function syncHkStatusRemote(input: {
  deskRoomId: string;
  status: HkStatus;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  /** Desk `occupied` is UI-only — API enums are clean|dirty|inspected|ooo. */
  const status: "clean" | "dirty" | "inspected" | "ooo" =
    input.status === "occupied" ? "inspected" : input.status;
  const roomId = await resolveApiRoomId(input.deskRoomId);
  if (!roomId) return { ok: false, error: `Room not found for ${input.deskRoomId}` };
  const res = await runCommand("housekeeping.setStatus", {
    roomId,
    status,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}

export async function syncNightAuditRemote(): Promise<
  | {
      ok: true;
      businessDate: string;
      nextDate: string;
      postedNights: number;
      noShows: number;
      expiredHolds: number;
      status: string;
    }
  | { ok: false; error: string }
> {
  const res = await runCommand<{
    businessDate: string;
    nextDate?: string;
    postedNights?: number;
    noShows?: number;
    expiredHolds?: number;
    status: string;
    idempotent?: boolean;
  }>("night_audit.run", {
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  const d = res.data;
  if (d.status === "already_closed" || d.idempotent) {
    return {
      ok: true,
      businessDate: d.businessDate,
      nextDate: d.nextDate ?? d.businessDate,
      postedNights: d.postedNights ?? 0,
      noShows: d.noShows ?? 0,
      expiredHolds: d.expiredHolds ?? 0,
      status: d.status,
    };
  }
  return {
    ok: true,
    businessDate: d.businessDate,
    nextDate: d.nextDate ?? d.businessDate,
    postedNights: d.postedNights ?? 0,
    noShows: d.noShows ?? 0,
    expiredHolds: d.expiredHolds ?? 0,
    status: d.status,
  };
}

type ApiFolioLine = {
  id: string;
  description: string;
  net: number;
  scAmount?: number;
  gstAmount?: number;
  totalAmount?: number;
  kind: string;
  sourceId?: string;
  stream?: "master" | "personal";
};

type ApiDailyPlan = {
  date: string;
  nightlyNet: number;
  mealPlan: MealPlan;
  extraBed?: boolean;
  focReason?: string;
};

type ApiBooking = {
  /** Joined client-side from `/v1/bookings/daily-plans` (first line). */
  dailyPlans?: ApiDailyPlan[];
  notes?: string | null;
  billingMode?: StayBillingMode | null;
  id: string;
  confirmationNo: string;
  status: string;
  guestName: string;
  guestId?: string | null;
  passportOrCid?: string | null;
  nationality?: string | null;
  companionName?: string | null;
  companionPassportOrCid?: string | null;
  companionNationality?: string | null;
  checkIn: string;
  checkOut: string;
  source: string;
  createdAt?: string | null;
  agentId?: string | null;
  agencyName?: string | null;
  groupId?: string | null;
  adults?: number | null;
  children?: number | null;
  guestPhone?: string | null;
  vip?: boolean;
  logistics?: StayLogistics | null;
  lines: {
    id: string;
    roomTypeId: string;
    mealPlan: string;
    roomId: string | null;
    netAmount: number | null;
  }[];
  folioBalance?: number;
  agencyBalance?: number;
  folioId?: string;
  agencyFolioId?: string;
  folioLines?: ApiFolioLine[];
};

export function mapApiFolioKind(kind: string): Stay["folioLines"][number]["kind"] {
  if (isFolioChargeKind(kind)) return kind;
  if (
    kind === "sc" ||
    kind === "bst" ||
    kind === "payment" ||
    kind === "adjustment"
  ) {
    return kind;
  }
  if (kind === "reversal" || kind === "charge") return "adjustment";
  return "adjustment";
}

function mapApiFolioLines(lines: ApiFolioLine[] | undefined): Stay["folioLines"] {
  if (!lines?.length) return [];
  return lines.map((l) => {
    const rawKind = l.kind;
    const kind = mapApiFolioKind(rawKind);
    const net = l.net;
    const stream: "master" | "personal" =
      l.stream ??
      (kind === "room" || /meal plan/i.test(l.description) ? "master" : "personal");
    const hasStored =
      typeof l.totalAmount === "number" && Number.isFinite(l.totalAmount);

    /* Real payments only — never treat reversals/FOC credits as payment (that dropped SC and left Nu 6,109). */
    if (rawKind === "payment" || kind === "payment") {
      return {
        id: l.id,
        postedAt: new Date().toISOString(),
        kind: "payment" as const,
        description: l.description,
        netAmount: net,
        scAmount: 0,
        bstAmount: 0,
        totalAmount: hasStored ? l.totalAmount! : net,
        voided: false,
        stream: (l.stream ??
          (/^(Agent settlement|TDS withheld by agent)/i.test(l.description) ? "master" : "personal")) as
          | "master"
          | "personal",
      };
    }

    if (hasStored) {
      return {
        id: l.id,
        postedAt: new Date().toISOString(),
        kind,
        description: l.description,
        netAmount: net,
        scAmount: l.scAmount ?? 0,
        bstAmount: l.gstAmount ?? 0,
        totalAmount: l.totalAmount!,
        voided: false,
        stream,
      };
    }

    /* Preserve API net (sheet-quote cents). Do not Math.round net — that caused Nu 6,109 leaks with reversals. */
    const sign = net < 0 ? -1 : 1;
    const absNet = Math.abs(net);
    const tax = propertyTaxBreakdown(absNet);
    const scAmount = tax.scAmount > 0 ? Math.round(absNet * 0.1 * 100) / 100 : 0;
    const bstAmount = tax.bstAmount;
    const totalAmount =
      Math.round((absNet + scAmount + bstAmount) * 100) / 100;
    return {
      id: l.id,
      postedAt: new Date().toISOString(),
      kind,
      description: l.description,
      netAmount: net,
      scAmount: sign * scAmount,
      bstAmount: sign * bstAmount,
      totalAmount: sign * totalAmount,
      voided: false,
      stream,
    };
  });
}

function typeCodeFromApiRoomTypeId(id: string): RoomTypeCode {
  return typeCodeByApiRoomTypeId.get(id) ?? "";
}

function mapApiStatus(status: string): BookingStatus {
  if (status === "expired") return "cancelled";
  if (
    status === "confirmed" ||
    status === "held" ||
    status === "checked_in" ||
    status === "checked_out" ||
    status === "cancelled" ||
    status === "no_show"
  ) {
    return status;
  }
  return "confirmed";
}

function mapApiSource(
  source: string,
  opts?: { agentId?: string | null; agencyName?: string | null },
): BookingSource {
  if (source === "agent_portal" || source === "agent") return "agent";
  if (source === "ota" || source === "channel") return "ota";
  if (source === "web") return "direct";
  // Rack import (`xlsx_grid`) + real agency → agent; WIG stays walk-in.
  const agency = opts?.agencyName?.trim() ?? "";
  const walkInAgency =
    !agency ||
    /^walk[\s-]?in/i.test(agency) ||
    agency.toUpperCase() === "WIG";
  if ((opts?.agentId || agency) && !walkInAgency) return "agent";
  return "walk_in";
}

export function mapApiBookingToStay(
  b: ApiBooking,
  rooms: Room[],
  opts?: {
    apiRooms?: { id: string; number: string }[];
    roomTypes?: { id: string; code: string }[];
    groupsById?: Map<string, { name: string; agentId?: string | null }>;
  },
): Stay {
  const line = b.lines[0];
  const typeFromApi = line
    ? opts?.roomTypes?.find((t) => t.id === line.roomTypeId)?.code
    : undefined;
  const typeCode = normalizeRoomTypeCode(
    typeFromApi ?? (line ? typeCodeFromApiRoomTypeId(line.roomTypeId) : ""),
  );
  const deskRoomId = line?.roomId
    ? apiIdToDeskRoomId(line.roomId, rooms, opts?.apiRooms)
    : null;
  const room = deskRoomId ? rooms.find((r) => r.id === deskRoomId) : null;
  const companionName = b.companionName?.trim() || "";
  const companions = companionName
    ? [
        {
          name: companionName,
          passportOrCid: b.companionPassportOrCid?.trim() || undefined,
          nationality: b.companionNationality?.trim() || undefined,
        },
      ]
    : undefined;
  const group = b.groupId ? opts?.groupsById?.get(b.groupId) : undefined;
  const groupName = group?.name?.trim() || null;
  const agencyName = b.agencyName?.trim() || groupName || null;
  const notes = b.notes?.trim() || undefined;
  const billingMode = isStayBillingMode(b.billingMode)
    ? b.billingMode
    : billingModeFromNotes(notes);
  return {
    id: b.id,
    confirmationNo: b.confirmationNo,
    status: mapApiStatus(b.status),
    guestName: b.guestName,
    guestPhone: b.guestPhone?.trim() || "",
    guestEmail: "",
    nationality: b.nationality?.trim() || "International",
    /* Empty until desk captures ID — never seed "Pending" (blocks hover CI falsely). */
    passportOrCid: b.passportOrCid?.trim() || "",
    vip: b.vip === true,
    logistics: b.logistics ?? null,
    apiGuestId: b.guestId ?? undefined,
    roomId: room?.id ?? null,
    roomNumber: room?.number ?? null,
    typeCode,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    mealPlan: ((line?.mealPlan as MealPlan) ?? "EP"),
    createdAt: b.createdAt?.trim() || null,
    agentId: b.agentId ?? null,
    source: mapApiSource(b.source, {
      agentId: b.agentId,
      agencyName,
    }),
    nightlyNet:
      line?.netAmount ??
      rateSheetTypeMeta(typeCode)?.nightlyNet ??
      0,
    groupId: b.groupId ?? null,
    groupName,
    agencyName,
    folioLines: mapApiFolioLines(b.folioLines),
    audit: [],
    holdExpiresAt: b.status === "held" ? `${b.checkIn}T18:00:00` : null,
    depositPaid: 0,
    notes,
    billingMode,
    adults: b.adults ?? undefined,
    children: b.children ?? undefined,
    companions,
    ...(b.dailyPlans && b.dailyPlans.length > 0
      ? { dailyPlans: b.dailyPlans.map((d) => ({ ...d, extraBed: d.extraBed === true })) }
      : {}),
    apiBookingId: b.id,
    apiBookingLineId: line?.id,
    apiFolioId: b.folioId,
    apiAgencyFolioId: b.agencyFolioId,
    apiAgencyBalance:
      typeof b.agencyBalance === "number" ? b.agencyBalance : null,
    apiGuestBalance:
      typeof b.folioBalance === "number" ? b.folioBalance : null,
    syncPending: false,
  };
}

export type ApiRoomHold = {
  roomId: string;
  stayDate: string;
  staffId: string;
  holdToken: string;
  expiresAt: string;
};

export type ApiRoomBlock = {
  id: string;
  roomId: string;
  blockKind: "ooo" | "oos" | "hold";
  fromDate: string;
  toDate: string;
  reason: string;
};

export type FoHydrateResult =
  | {
      ok: true;
      businessDate: string;
      bookings: ApiBooking[];
      roomBlocks: ApiRoomBlock[];
      roomHolds: ApiRoomHold[];
      rooms: Room[];
      apiRooms: { id: string; number: string }[];
      roomTypes: { id: string; code: string; name: string }[];
      groupsById: Map<string, { name: string; agentId?: string | null }>;
      kpis: {
        occupancyPct: number | null;
        arrivalsLeft: number;
        departuresLeft: number;
        dirtyRooms: number;
        openBalances: number;
      };
      alerts: { id: string; severity: string; text: string; href: string }[];
    }
  | { ok: false; error: string };

function deskRoomsFromApi(input: {
  rooms: { id: string; number: string; floor: string | null; hkStatus: string; roomTypeId: string }[];
  roomTypes: { id: string; code: string; name: string }[];
}): Room[] {
  const typeById = new Map(input.roomTypes.map((t) => [t.id, t]));
  return [...input.rooms]
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
    .map((r) => {
      const t = typeById.get(r.roomTypeId);
      const floorNum = Number.parseInt(String(r.floor ?? r.number[0] ?? "1"), 10);
      const hk = r.hkStatus as HkStatus;
      return {
        id: `rm-${r.number}`,
        number: r.number,
        floor: Number.isFinite(floorNum) ? floorNum : 1,
        typeCode: normalizeRoomTypeCode(t?.code),
        typeName: t?.name || rateSheetTypeMeta(t?.code).name || "Room",
        hkStatus:
          hk === "clean" ||
          hk === "dirty" ||
          hk === "inspected" ||
          hk === "ooo" ||
          hk === "occupied"
            ? hk
            : "clean",
      } satisfies Room;
    });
}

export async function hydrateFrontOfficeRemote(): Promise<FoHydrateResult> {
  try {
    const propertyId = sessionPropertyId();
    const day = await apiGet<{
      ok: boolean;
      businessDate: string;
      kpis: {
        occupancyPct: number | null;
        arrivalsLeft: number;
        departuresLeft: number;
        dirtyRooms: number;
        openBalances: number;
      };
      alerts: { id: string; severity: string; text: string; href: string }[];
    }>(`/v1/desk/day?propertyId=${propertyId}`);
    const res = await apiGet<{
      ok: boolean;
      bookings: ApiBooking[];
      roomTypes?: { id: string; code: string; name: string }[];
      groups?: { id: string; name: string; agentId?: string | null }[];
    }>(`/v1/reservations?propertyId=${propertyId}`);
    const snap = await apiGet<
      SettingsSnapshot & {
        ok: boolean;
        rooms: {
          id: string;
          number: string;
          floor: string | null;
          hkStatus: string;
          roomTypeId: string;
        }[];
        roomTypes: { id: string; code: string; name: string; baseOccupancy?: number }[];
      }
    >(`/v1/settings/snapshot?propertyId=${propertyId}`);
    useSettingsStore.getState().applyServerSnapshot(propertyId, snap);
    if (snap.property) {
      const { useCommercialStore } = await import("./commercial-store");
      useCommercialStore.getState().applyPropertyTaxFlags({
        scOn: typeof snap.property.scRate === "number" ? snap.property.scRate > 0 : true,
        gstOn: Boolean(snap.property.gstEnabled),
      });
    }
    try {
      const { loadInvoiceDesign } = await import("./invoice-design-remote");
      await loadInvoiceDesign();
    } catch (err) {
      console.error("[fo-remote] invoice design hydrate failed", err);
    }
    rememberInventory(snap.rooms ?? [], snap.roomTypes ?? []);
    setTenantRoomTypes(snap.roomTypes ?? []);
    if (snap.property?.name?.trim()) {
      try {
        const { applyPropertyHotelIdentity } = await import("./hotel-identity");
        await applyPropertyHotelIdentity(snap.property.name.trim());
      } catch (err) {
        console.warn("[fo-remote] settings hotel identity sync skipped", err);
      }
    }
    let roomBlocks: ApiRoomBlock[] = [];
    let roomHolds: ApiRoomHold[] = [];
    try {
      const blocksRes = await apiGet<{
        ok: boolean;
        blocks: ApiRoomBlock[];
        holds?: ApiRoomHold[];
      }>(`/v1/stayview/blocks?propertyId=${propertyId}`);
      roomBlocks = blocksRes.blocks ?? [];
      roomHolds = blocksRes.holds ?? [];
    } catch (err) {
      console.error("[fo-remote] stayview/blocks hydrate failed", err);
    }
    let bookings = res.bookings ?? [];
    try {
      const plansRes = await apiGet<{
        ok: boolean;
        lines: { lineId: string; bookingId: string; dailyPlans: ApiDailyPlan[] }[];
      }>(`/v1/bookings/daily-plans`);
      const byLine = new Map((plansRes.lines ?? []).map((l) => [l.lineId, l.dailyPlans]));
      if (byLine.size > 0) {
        bookings = bookings.map((b) => {
          const plans = b.lines[0] ? byLine.get(b.lines[0].id) : undefined;
          return plans ? { ...b, dailyPlans: plans } : b;
        });
      }
    } catch (err) {
      /* Merge keeps any prior local dailyPlans; package posting still has the stay meal plan. */
      console.error("[fo-remote] daily-plans hydrate failed", err);
    }
    const roomTypes = snap.roomTypes ?? res.roomTypes ?? [];
    const apiRooms = (snap.rooms ?? []).map((r) => ({ id: r.id, number: r.number }));
    const rooms = deskRoomsFromApi({
      rooms: snap.rooms ?? [],
      roomTypes,
    });
    const groupsById = new Map(
      (res.groups ?? []).map((g) => [g.id, { name: g.name, agentId: g.agentId ?? null }]),
    );
    return {
      ok: true,
      businessDate: day.businessDate,
      bookings,
      roomBlocks,
      roomHolds,
      rooms,
      apiRooms,
      roomTypes,
      groupsById,
      kpis: day.kpis,
      alerts: day.alerts ?? [],
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "FO hydrate failed",
    };
  }
}

export function stayApiId(stay: Stay): string | undefined {
  return stay.apiBookingId;
}

/** Issue sealed tax invoice via API (gapless seq when DB bound). */
export async function syncIssueFiscalDocRemote(input: {
  folioId?: string | null;
  kind: "PSBN" | "INV";
  amount: number;
  party: string;
  partyType: "guest" | "agent";
  guestName?: string;
  stayRef?: string;
  bookingId?: string;
  settlementStatus?: "unpaid" | "partial" | "paid";
  idempotencyKey?: string;
}): Promise<
  | {
      ok: true;
      data: {
        id: string;
        docNo: string;
        kind: string;
        amount: number;
        status: string;
        settlementStatus: string;
      };
    }
  | { ok: false; error: string }
> {
  const res = await runCommand<{
    id: string;
    docNo: string;
    kind: string;
    amount: number;
    status: string;
    settlementStatus: string;
  }>("finance.issueFiscalDoc", {
    folioId: input.folioId ?? null,
    kind: input.kind,
    amount: input.amount,
    party: input.party,
    partyType: input.partyType,
    guestName: input.guestName,
    stayRef: input.stayRef,
    bookingId: input.bookingId,
    settlementStatus: input.settlementStatus ?? "unpaid",
    idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

export async function syncSettleFiscalDocRemote(input: {
  docId: string;
  amount: number;
  tender: "cash" | "card" | "mbob" | "bank" | "agent_credit" | "rma_qr";
  externalRef?: string;
  folioId?: string;
  idempotencyKey?: string;
}): Promise<
  | {
      ok: true;
      data: {
        id: string;
        docNo: string;
        amount: number;
        settlementStatus: string;
        rcpDocNo: string;
      };
    }
  | { ok: false; error: string }
> {
  const res = await runCommand<{
    id: string;
    docNo: string;
    amount: number;
    settlementStatus: string;
    rcpDocNo: string;
  }>("finance.settleFiscalDoc", {
    docId: input.docId,
    amount: input.amount,
    tender: input.tender,
    externalRef: input.externalRef,
    folioId: input.folioId,
    idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

export async function syncVoidFiscalDocRemote(input: {
  docId: string;
  reason: string;
  idempotencyKey?: string;
}): Promise<
  | { ok: true; data: { id: string; docNo: string; status: string; amount: number } }
  | { ok: false; error: string }
> {
  const res = await runCommand<{
    id: string;
    docNo: string;
    status: string;
    amount: number;
  }>("finance.voidFiscalDoc", {
    docId: input.docId,
    reason: input.reason,
    idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}
