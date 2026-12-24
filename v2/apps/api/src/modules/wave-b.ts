import {
  assertPersonalFolioCleared,
  permission,
  formatConfirmationNo,
  hotelDocPrefix,
  moveFromDatePlan,
  nightsBetween,
} from "@hos-v2/domain";
import {
  closeBusinessDayPersist,
  assignRoomsPersist,
  holdRoomPersist,
  releaseRoomHoldPersist,
  blockRoomPersist,
  changeBookingDatesPersist,
  createReservationPersist,
  currentRoomForLine,
  ensureAgencyFolioPersist,
  getDb,
  queryParams,
  releaseRoomBlockPersist,
  setBookingGroupPersist,
  updateBookingGuestRosterPersist,
  updateBookingBillingModePersist,
  updateBookingLinePersist,
  updateBookingNotesPersist,
  updateBookingStatusPersist,
  cancelBookingPersist,
  upsertGuestPersist,
} from "@hos-v2/db";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { notifyStayLifecycleAlert } from "./hermes/hermes-notifier.js";
import {
  bookingLinesNeedingRoomNight,
  nightAuditRoomIdempotencyKey,
  roomNightNetForDate,
  scheduledRoomNet,
} from "./night-audit-room.js";
import { derivedIdempotencyKey, findReversalOf, isReversalLine } from "../platform/folio-lines.js";
import { nightComponentOf } from "./stay-rebill.js";
import { voidLineWithReversalCore } from "./wave-c.js";
import { commandHandlers, registerCommand } from "./registry.js";

registerCommand("reservations.createReservation", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      guestName: z.string().min(1),
      guestId: z.string().uuid().optional(),
      checkIn: z.string(),
      checkOut: z.string(),
      roomTypeId: z.string().uuid(),
      ratePlanId: z.string().uuid().optional(),
      /** Negotiated EP room net (BTN). Wins over rate-plan cell when set. */
      nightlyNet: z.number().finite().min(0).max(10_000_000).optional(),
      mealPlan: z.enum(["EP", "CP", "MAP", "AP"]).default("EP"),
      groupId: z.string().uuid().optional(),
      agentId: z.string().uuid().optional(),
      /** Tour operator label for partner portal / hydrate (e.g. Yangphel Adventure Travel). */
      agencyName: z.string().min(1).max(120).optional(),
      /** Group label for a new group row (StayView / Print Studio header). */
      groupName: z.string().trim().max(160).optional(),
      nationality: z.string().trim().max(80).optional(),
      guestPhone: z.string().trim().max(40).optional(),
      adults: z.number().int().min(0).max(20).optional(),
      children: z.number().int().min(0).max(20).optional(),
      source: z.enum(["desk", "agent_portal", "web", "ota", "channel"]).default("desk"),
      confirm: z.boolean().default(true),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);

  const denied =
    assertPermission(ctx.actor, permission("reservations", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const nights = nightsBetween(input.checkIn, input.checkOut);
  if (nights < 1) {
    return { ok: false, error: "checkOut must be after checkIn", code: "VALIDATION" };
  }

  const typeOk = store.roomTypes.some(
    (t) => t.id === input.roomTypeId && t.propertyId === input.propertyId,
  );
  if (!typeOk) return { ok: false, error: "Unknown room type", code: "NOT_FOUND" };

  const prop = store.ensureDemoProperty(input.propertyId);
  let guestId = input.guestId ?? null;
  let createdGuestId: string | null = null;
  if (guestId && !store.guests.some((g) => g.id === guestId && g.propertyId === input.propertyId)) {
    return { ok: false, error: "Guest not found for this property", code: "NOT_FOUND" };
  }
  if (!guestId) {
    const g = {
      id: crypto.randomUUID(),
      propertyId: input.propertyId,
      fullName: input.guestName,
      nationality: input.nationality || null,
      phone: input.guestPhone || null,
      email: null,
      vip: false,
    };
    store.guests.push(g);
    guestId = g.id;
    createdGuestId = g.id;
  }

  let netAmount: number | null =
    input.nightlyNet != null && Number.isFinite(input.nightlyNet)
      ? input.nightlyNet
      : null;
  if (netAmount == null && input.ratePlanId) {
    const cell = store.rates.find(
      (r) =>
        r.propertyId === input.propertyId &&
        r.ratePlanId === input.ratePlanId &&
        r.roomTypeId === input.roomTypeId &&
        r.stayDate === input.checkIn,
    );
    netAmount = cell?.netAmount ?? null;
  }

  const bookingId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  const seq = store.nextBookingSeq(input.propertyId);
  const confirmationNo = formatConfirmationNo(hotelDocPrefix(prop.name), seq);
  const status = input.confirm ? "confirmed" : "held";

  const booking = {
    id: bookingId,
    propertyId: input.propertyId,
    confirmationNo,
    status,
    guestId,
    guestName: input.guestName,
    agentId: input.agentId ?? null,
    groupId: input.groupId ?? null,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    source: input.source,
    createdAt: new Date().toISOString(),
    agencyName: input.agencyName?.trim() || null,
    adults: input.adults ?? null,
    children: input.children ?? null,
    billingMode: "standard" as const,
    lines: [
      {
        id: lineId,
        bookingId,
        roomTypeId: input.roomTypeId,
        ratePlanId: input.ratePlanId ?? null,
        netAmount,
        mealPlan: input.mealPlan,
        roomId: null,
      },
    ],
  };
  store.bookings.push(booking);

  const folioId = crypto.randomUUID();
  store.folios.push({
    id: folioId,
    propertyId: input.propertyId,
    bookingId,
    payerType: "guest",
    status: "open",
    balance: 0,
  });

  let agencyFolioId: string | undefined;
  // Tour parties + agent-source FITs get a master (agency) folio for room+meal.
  if (input.agentId || input.groupId || input.source === "agent_portal") {
    agencyFolioId = crypto.randomUUID();
    store.folios.push({
      id: agencyFolioId,
      propertyId: input.propertyId,
      bookingId,
      payerType: "agent",
      status: "open",
      balance: 0,
    });
  }

  const db = getDb();
  if (db) {
    const rt = store.roomTypes.find((t) => t.id === input.roomTypeId);
    const persisted = await createReservationPersist(db, {
      propertyId: input.propertyId,
      bookingId,
      lineId,
      folioId,
      agencyFolioId,
      guestId,
      guestName: input.guestName,
      confirmationNo,
      status,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      roomTypeId: input.roomTypeId,
      ratePlanId: input.ratePlanId ?? null,
      mealPlan: input.mealPlan,
      source: input.source,
      groupId: input.groupId ?? null,
      netAmount,
      roomTypeCode: rt?.code,
      roomTypeName: rt?.name,
      groupName: input.groupName || null,
      guestNationality: input.nationality || null,
      guestPhone: input.guestPhone || null,
      adults: input.adults ?? null,
      children: input.children ?? null,
      agentId: input.agentId ?? null,
      agencyName: input.agencyName?.trim() || null,
      actor: ctx.actor.staffId,
    });
    if (!persisted.ok) {
      store.bookings = store.bookings.filter((b) => b.id !== bookingId);
      store.folios = store.folios.filter((f) => f.bookingId !== bookingId);
      if (createdGuestId) store.guests = store.guests.filter((g) => g.id !== createdGuestId);
      const validation: Record<string, string> = {
        AGENT_NOT_IN_PROPERTY: "Agent not found for this property",
        ROOM_TYPE_NOT_IN_PROPERTY: "Room category belongs to another hotel — reload the desk",
      };
      return {
        ok: false,
        error: validation[persisted.error] ?? persisted.error,
        code: validation[persisted.error] ? "VALIDATION" : "PERSIST",
      };
    }
    if (persisted.agentId && !booking.agentId) booking.agentId = persisted.agentId;
  }
  /* The persist path inserts a new v2.groups row; mirror it in memory so /v1/reservations
     returns the group name before the next boot hydrate (else the desk shows the raw id). */
  if (
    input.groupId &&
    !store.groups.some((g) => g.id === input.groupId && g.propertyId === input.propertyId)
  ) {
    store.groups.push({
      id: input.groupId,
      propertyId: input.propertyId,
      name: input.groupName?.trim() || input.agencyName?.trim() || `Group ${confirmationNo}`,
      agentId: booking.agentId,
    });
  }

  ctx.audit({
    action: "reservations.createReservation",
    entityType: "booking",
    entityId: bookingId,
    after: { confirmationNo, guestName: input.guestName, nights, status, folioId, agencyFolioId },
  });
  ctx.emit({
    type: status === "confirmed" ? "booking.confirmed" : "booking.created",
    aggregateType: "booking",
    aggregateId: bookingId,
    payload: {
      confirmationNo,
      lineId,
      roomTypeId: input.roomTypeId,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      source: input.source,
      folioId,
      agencyFolioId,
    },
  });

  return {
    ok: true,
    data: {
      bookingId,
      lineId,
      confirmationNo,
      status,
      nights,
      folioId,
      agencyFolioId,
      guestId,
    },
  };
});

/** Ensure a master (agent) folio exists for tour / agent stays — idempotent. */
registerCommand("reservations.ensureAgencyFolio", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("reservations", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };

  const existing = store.folios.find(
    (f) => f.bookingId === booking.id && f.payerType === "agent",
  );
  if (existing) {
    return { ok: true, data: { agencyFolioId: existing.id, created: false } };
  }

  const agencyFolioId = crypto.randomUUID();
  store.folios.push({
    id: agencyFolioId,
    propertyId: input.propertyId,
    bookingId: booking.id,
    payerType: "agent",
    status: "open",
    balance: 0,
  });

  const db = getDb();
  if (db) {
    const persisted = await ensureAgencyFolioPersist(db, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      agencyFolioId,
    });
    if (!persisted.ok) {
      store.folios = store.folios.filter((f) => f.id !== agencyFolioId);
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "reservations.ensureAgencyFolio",
    entityType: "folio",
    entityId: agencyFolioId,
    after: { bookingId: booking.id, payerType: "agent" },
  });
  return { ok: true, data: { agencyFolioId, created: true } };
});

/** Solo booking joins a party (extra room added from a later night). Group must be on this property. */
registerCommand("reservations.joinGroup", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      groupId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  const group = store.groups.find(
    (g) => g.id === input.groupId && g.propertyId === input.propertyId,
  );
  if (!group) return { ok: false, error: "Group not found", code: "NOT_FOUND" };
  if (booking.groupId === input.groupId) {
    return { ok: true, data: { bookingId: booking.id, groupId: group.id, groupName: group.name } };
  }
  if (booking.groupId) {
    return { ok: false, error: "Booking is already in another group", code: "STATE" };
  }
  if (["cancelled", "no_show", "checked_out"].includes(booking.status)) {
    return { ok: false, error: "Only a live booking can join a group", code: "STATE" };
  }
  const db = getDb();
  if (db) {
    const persisted = await setBookingGroupPersist(db, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      groupId: group.id,
    });
    if (!persisted.ok) return { ok: false, error: persisted.error, code: "PERSIST" };
  }
  booking.groupId = group.id;
  ctx.audit({
    action: "reservations.joinGroup",
    entityType: "booking",
    entityId: booking.id,
    after: { groupId: group.id },
  });
  return { ok: true, data: { bookingId: booking.id, groupId: group.id, groupName: group.name } };
});

const HOLD_TTL_MS = 3 * 60 * 1000;

function liveHolds(propertyId: string, roomId: string, stayDate: string) {
  const now = Date.now();
  return store.roomHolds.filter(
    (h) =>
      h.propertyId === propertyId &&
      h.roomId === roomId &&
      h.stayDate === stayDate &&
      Date.parse(h.expiresAt) > now,
  );
}

function dropHolds(propertyId: string, roomId: string, stayDates: string[]): void {
  const nights = new Set(stayDates);
  store.roomHolds = store.roomHolds.filter(
    (h) => !(h.propertyId === propertyId && h.roomId === roomId && nights.has(h.stayDate)),
  );
}

registerCommand("stayview.holdRoom", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      roomId: z.string().uuid(),
      stayDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(60),
      holdToken: z.string().uuid(),
      bookingLineId: z.string().uuid().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const room = store.rooms.find((r) => r.id === input.roomId && r.propertyId === input.propertyId);
  if (!room) return { ok: false, error: "Room not found", code: "NOT_FOUND" };

  const db = getDb();
  if (db) {
    const persisted = await holdRoomPersist({
      propertyId: input.propertyId,
      roomId: input.roomId,
      stayDates: input.stayDates,
      staffId: ctx.actor.staffId,
      holdToken: input.holdToken,
      bookingLineId: input.bookingLineId ?? null,
      idempotencyKey: input.idempotencyKey,
    });
    if (!persisted.ok) return { ok: false, error: persisted.error, code: persisted.code };
    const expiresAt = persisted.expiresAt;
    dropHolds(input.propertyId, input.roomId, input.stayDates);
    for (const stayDate of input.stayDates) {
      store.roomHolds.push({
        id: crypto.randomUUID(),
        propertyId: input.propertyId,
        roomId: input.roomId,
        stayDate,
        staffId: ctx.actor.staffId,
        holdToken: input.holdToken,
        bookingLineId: input.bookingLineId ?? null,
        expiresAt,
      });
    }
    ctx.emit({
      type: "room.held",
      aggregateType: "room",
      aggregateId: input.roomId,
      payload: { roomId: input.roomId, stayDates: input.stayDates, roomNumber: room.number },
    });
    return { ok: true, data: { roomNumber: room.number, expiresAt, holdToken: input.holdToken } };
  }

  for (const stayDate of input.stayDates) {
    const clash = store.assignments.find(
      (a) =>
        a.active &&
        a.propertyId === input.propertyId &&
        a.roomId === input.roomId &&
        a.stayDate === stayDate &&
        a.bookingLineId !== input.bookingLineId,
    );
    if (clash) return { ok: false, error: `Room ${room.number} was just taken`, code: "CONFLICT" };
    const other = liveHolds(input.propertyId, input.roomId, stayDate).find(
      (h) => h.holdToken !== input.holdToken,
    );
    if (other) return { ok: false, error: `Room ${room.number} was just taken`, code: "HELD" };
  }
  const expiresAt = new Date(Date.now() + HOLD_TTL_MS).toISOString();
  dropHolds(input.propertyId, input.roomId, input.stayDates);
  for (const stayDate of input.stayDates) {
    store.roomHolds.push({
      id: crypto.randomUUID(),
      propertyId: input.propertyId,
      roomId: input.roomId,
      stayDate,
      staffId: ctx.actor.staffId,
      holdToken: input.holdToken,
      bookingLineId: input.bookingLineId ?? null,
      expiresAt,
    });
  }
  ctx.emit({
    type: "room.held",
    aggregateType: "room",
    aggregateId: input.roomId,
    payload: { roomId: input.roomId, stayDates: input.stayDates, roomNumber: room.number },
  });
  return { ok: true, data: { roomNumber: room.number, expiresAt, holdToken: input.holdToken } };
});

registerCommand("stayview.releaseRoomHold", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      holdToken: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const db = getDb();
  if (db) {
    const persisted = await releaseRoomHoldPersist({
      propertyId: input.propertyId,
      staffId: ctx.actor.staffId,
      holdToken: input.holdToken,
    });
    if (!persisted.ok) return { ok: false, error: persisted.error, code: "PERSIST" };
  }
  const before = store.roomHolds.length;
  store.roomHolds = store.roomHolds.filter(
    (h) =>
      !(
        h.propertyId === input.propertyId &&
        h.staffId === ctx.actor.staffId &&
        h.holdToken === input.holdToken
      ),
  );
  ctx.emit({
    type: "room.released",
    aggregateType: "room",
    aggregateId: input.holdToken,
    payload: { holdToken: input.holdToken },
  });
  return { ok: true, data: { released: before - store.roomHolds.length } };
});

registerCommand("stayview.assignRooms", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingLineId: z.string().uuid(),
      roomId: z.string().uuid(),
      /** assign = same type; upgrade = cross-type keep rate; move = same as assign + reason */
      mode: z.enum(["assign", "upgrade", "move"]).default("assign"),
      reason: z.string().max(200).optional(),
      /** Manager PIN attested by desk for dirty-room override (audit only). */
      dirtyOverridePin: z.string().min(4).max(8).optional(),
      /** Move from this night only (mid-stay); earlier nights keep their room. */
      fromDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      holdToken: z.string().uuid().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find((b) =>
    b.lines.some((l) => l.id === input.bookingLineId && b.propertyId === input.propertyId),
  );
  const line = booking?.lines.find((l) => l.id === input.bookingLineId);
  if (!booking || !line) return { ok: false, error: "Booking line not found", code: "NOT_FOUND" };

  const businessDate = store.ensureDemoProperty(input.propertyId).currentBusinessDate;
  /* In-house without a date = move from tonight; nights already slept keep their room. */
  const split = moveFromDatePlan({
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    businessDate,
    inHouse: booking.status === "checked_in",
    ...(input.fromDate ? { fromDate: input.fromDate } : {}),
  });
  if (!split.ok) return { ok: false, error: split.error, code: "VALIDATION" };
  const fromDate = split.keptNights.length > 0 ? split.fromDate : undefined;
  const windowFrom = split.fromDate;

  const room = store.rooms.find(
    (r) => r.id === input.roomId && r.propertyId === input.propertyId,
  );
  if (!room) return { ok: false, error: "Room not found", code: "NOT_FOUND" };
  if (input.mode !== "upgrade" && room.roomTypeId !== line.roomTypeId) {
    return { ok: false, error: "Room type mismatch (use upgrade to change type)", code: "VALIDATION" };
  }

  const activeBlock = store.roomBlocks.find(
    (b) =>
      b.propertyId === input.propertyId &&
      b.roomId === input.roomId &&
      b.releasedAt == null &&
      b.fromDate < booking.checkOut &&
      b.toDate > windowFrom,
  );
  if (activeBlock) {
    return {
      ok: false,
      error: `Room ${room.number} blocked (${activeBlock.blockKind}) until ${activeBlock.toDate}`,
      code: "BLOCKED",
    };
  }

  const dates = split.movedNights;
  for (const stayDate of dates) {
    const clash = store.assignments.find(
      (a) =>
        a.active &&
        a.roomId === input.roomId &&
        a.stayDate === stayDate &&
        a.bookingLineId !== input.bookingLineId,
    );
    if (clash) {
      return {
        ok: false,
        error: `Room ${room.number} already assigned on ${stayDate}`,
        code: "CONFLICT",
      };
    }
    const held = liveHolds(input.propertyId, input.roomId, stayDate).find(
      (h) => h.holdToken !== (input.holdToken ?? ""),
    );
    if (held) {
      return {
        ok: false,
        error: `Room ${room.number} was just taken`,
        code: "HELD",
      };
    }
  }

  const assignmentIds = dates.map(() => crypto.randomUUID());
  const dbAssign = getDb();
  if (dbAssign) {
    const persisted = await assignRoomsPersist(dbAssign, {
      propertyId: input.propertyId,
      bookingLineId: input.bookingLineId,
      roomId: input.roomId,
      stayDates: dates,
      assignmentIds,
      staffId: ctx.actor.staffId,
      holdToken: input.holdToken ?? null,
      ...(fromDate ? { fromDate } : {}),
    });
    if (!persisted.ok) {
      const taken = /just taken/i.test(persisted.error);
      return { ok: false, error: taken ? `Room ${room.number} was just taken` : persisted.error, code: taken ? "CONFLICT" : "PERSIST" };
    }
  }

  for (const a of store.assignments) {
    if (
      a.bookingLineId === input.bookingLineId &&
      a.active &&
      (!fromDate || a.stayDate >= fromDate)
    ) {
      a.active = false;
    }
  }
  dates.forEach((stayDate, i) => {
    store.assignments.push({
      id: assignmentIds[i]!,
      propertyId: input.propertyId,
      bookingLineId: input.bookingLineId,
      bookingId: booking.id,
      roomId: input.roomId,
      stayDate,
      active: true,
    });
  });
  dropHolds(input.propertyId, input.roomId, dates);
  line.roomId = currentRoomForLine(
    store.assignments.filter((a) => a.bookingLineId === input.bookingLineId && a.active),
    businessDate,
  );
  if (input.mode === "upgrade" && line.roomId === input.roomId) {
    /* Keep commercial rate; only inventory type changes (rate from a date = stay.rebillNights). */
    line.roomTypeId = room.roomTypeId;
  }

  ctx.audit({
    action:
      input.mode === "upgrade"
        ? "stayview.upgradeRoom"
        : input.mode === "move"
          ? "stayview.moveRoom"
          : "stayview.assignRooms",
    entityType: "booking_line",
    entityId: input.bookingLineId,
    after: {
      roomId: input.roomId,
      dates,
      mode: input.mode,
      reason: input.reason ?? null,
      dirtyOverride: Boolean(input.dirtyOverridePin),
      nightlyNetKept: line.netAmount,
    },
  });
  ctx.emit({
    type: "room.assigned",
    aggregateType: "booking_line",
    aggregateId: input.bookingLineId,
    payload: {
      roomId: input.roomId,
      stayDates: dates,
      roomNumber: room.number,
      mode: input.mode,
      dirtyOverride: Boolean(input.dirtyOverridePin),
    },
  });
  return {
    ok: true,
    data: {
      assigned: dates.length,
      roomNumber: room.number,
      mode: input.mode,
      fromDate: fromDate ?? booking.checkIn,
      currentRoomId: line.roomId,
    },
  };
});

registerCommand("stayview.changeDates", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (input.checkOut <= booking.checkIn) {
    return { ok: false, error: "checkOut must be after checkIn", code: "VALIDATION" };
  }
  if (["cancelled", "checked_out", "no_show"].includes(booking.status)) {
    return { ok: false, error: `Cannot change dates from ${booking.status}`, code: "STATE" };
  }

  const prevOut = booking.checkOut;
  const extending = input.checkOut > prevOut;
  const line = booking.lines[0];
  if (line?.roomId && extending) {
    for (const stayDate of store.datesBetween(prevOut, input.checkOut)) {
      const clash = store.assignments.find(
        (a) =>
          a.active &&
          a.roomId === line.roomId &&
          a.stayDate === stayDate &&
          a.bookingLineId !== line.id,
      );
      if (clash) {
        return {
          ok: false,
          error: `Room conflict on ${stayDate}`,
          code: "CONFLICT",
        };
      }
      const block = store.roomBlocks.find(
        (b) =>
          b.releasedAt == null &&
          b.roomId === line.roomId &&
          b.fromDate <= stayDate &&
          stayDate < b.toDate,
      );
      if (block) {
        return { ok: false, error: `Room blocked on ${stayDate}`, code: "BLOCKED" };
      }
    }
  }

  booking.checkOut = input.checkOut;
  const addedNights = extending
    ? store.datesBetween(prevOut, input.checkOut)
    : [];
  const removedNights = !extending
    ? store.datesBetween(input.checkOut, prevOut)
    : [];

  if (line) {
    for (const a of store.assignments) {
      if (a.bookingLineId !== line.id || !a.active) continue;
      if (a.stayDate >= input.checkOut) a.active = false;
    }
    if (line.roomId && extending) {
      for (const stayDate of addedNights) {
        store.assignments.push({
          id: crypto.randomUUID(),
          propertyId: input.propertyId,
          bookingLineId: line.id,
          bookingId: booking.id,
          roomId: line.roomId,
          stayDate,
          active: true,
        });
      }
    }
  }

  const dbDates = getDb();
  if (dbDates) {
    const persisted = await changeBookingDatesPersist(dbDates, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      checkOut: input.checkOut,
      bookingLineId: line?.id,
      roomId: line?.roomId ?? null,
      addedNights,
      removedNights,
    });
    if (!persisted.ok) {
      booking.checkOut = prevOut;
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }

  /* Dropped nights leave the bill too: reverse their room / meal / extra-bed lines (append-only). */
  if (removedNights.length > 0) {
    const bookingFolioIds = new Set(
      store.folios
        .filter((f) => f.bookingId === booking.id && f.propertyId === input.propertyId)
        .map((f) => f.id),
    );
    const dropped = store.folioLines.filter(
      (l) =>
        bookingFolioIds.has(l.folioId) &&
        !isReversalLine(l) &&
        !findReversalOf(store.folioLines, l) &&
        removedNights.some((d) => nightComponentOf(l.description, d) !== null),
    );
    for (const l of dropped) {
      const night = removedNights.find((d) => nightComponentOf(l.description, d) !== null)!;
      const reversed = await voidLineWithReversalCore(
        {
          propertyId: input.propertyId,
          folioId: l.folioId,
          lineId: l.id,
          reason: `Shorten stay · drop ${night}`,
          idempotencyKey: derivedIdempotencyKey(input.idempotencyKey, `drop:${l.id}`),
        },
        ctx,
      );
      if (!reversed.ok) return reversed;
    }
    if (line?.dailyPlans) {
      line.dailyPlans = line.dailyPlans.filter((p) => p.date < input.checkOut);
    }
  }

  ctx.audit({
    action: "stayview.changeDates",
    entityType: "booking",
    entityId: booking.id,
    after: {
      checkOut: input.checkOut,
      prevOut,
      addedNights,
      removedNights,
    },
  });
  ctx.emit({
    type: "booking.modified",
    aggregateType: "booking",
    aggregateId: booking.id,
    payload: { checkOut: input.checkOut, addedNights, removedNights },
  });
  return {
    ok: true,
    data: {
      checkOut: input.checkOut,
      addedNights,
      removedNights,
      nightlyNet: line?.netAmount ?? 0,
      mealPlan: line?.mealPlan ?? "EP",
    },
  };
});

registerCommand("stayview.blockRoom", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      roomId: z.string().uuid(),
      fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      blockKind: z.enum(["ooo", "oos", "hold"]).default("ooo"),
      reason: z.string().min(1).max(200),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (input.toDate <= input.fromDate) {
    return { ok: false, error: "toDate must be after fromDate", code: "VALIDATION" };
  }
  const room = store.rooms.find(
    (r) => r.id === input.roomId && r.propertyId === input.propertyId,
  );
  if (!room) return { ok: false, error: "Room not found", code: "NOT_FOUND" };

  const overlapAssign = store.assignments.find(
    (a) =>
      a.active &&
      a.roomId === input.roomId &&
      a.stayDate >= input.fromDate &&
      a.stayDate < input.toDate,
  );
  if (overlapAssign) {
    return {
      ok: false,
      error: "Cannot block — active assignment overlaps window",
      code: "CONFLICT",
    };
  }

  const block = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    roomId: input.roomId,
    blockKind: input.blockKind,
    fromDate: input.fromDate,
    toDate: input.toDate,
    reason: input.reason,
    releasedAt: null as string | null,
  };
  const dbBlock = getDb();
  if (dbBlock) {
    const persisted = await blockRoomPersist(dbBlock, {
      id: block.id,
      propertyId: input.propertyId,
      roomId: input.roomId,
      blockKind: input.blockKind,
      fromDate: input.fromDate,
      toDate: input.toDate,
      reason: input.reason,
    });
    if (!persisted.ok) {
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }
  store.roomBlocks.push(block);
  if (input.blockKind === "ooo") {
    room.hkStatus = "ooo";
  }
  ctx.audit({
    action: "stayview.blockRoom",
    entityType: "room",
    entityId: input.roomId,
    after: block,
  });
  ctx.emit({
    type: "room.blocked",
    aggregateType: "room",
    aggregateId: input.roomId,
    payload: block,
  });
  return { ok: true, data: block };
});

registerCommand("stayview.releaseRoomBlock", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      blockId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const block = store.roomBlocks.find(
    (b) => b.id === input.blockId && b.propertyId === input.propertyId,
  );
  if (!block) return { ok: false, error: "Block not found", code: "NOT_FOUND" };
  if (block.releasedAt) {
    return { ok: true, data: block };
  }
  const dbRelease = getDb();
  if (dbRelease) {
    const persisted = await releaseRoomBlockPersist(dbRelease, {
      propertyId: input.propertyId,
      blockId: input.blockId,
    });
    if (!persisted.ok) {
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }
  block.releasedAt = new Date().toISOString();
  const room = store.rooms.find((r) => r.id === block.roomId);
  if (room && room.hkStatus === "ooo") {
    room.hkStatus = "dirty";
  }
  ctx.audit({
    action: "stayview.releaseRoomBlock",
    entityType: "room_block",
    entityId: block.id,
    after: block,
  });
  ctx.emit({
    type: "room.unblocked",
    aggregateType: "room",
    aggregateId: block.roomId,
    payload: { blockId: block.id },
  });
  return { ok: true, data: block };
});

registerCommand("reservations.checkIn", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      /** Desk-attested manager PIN — clears dirty HK so CI can proceed. */
      dirtyOverridePin: z.string().min(4).max(8).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("desk", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (!["confirmed", "held"].includes(booking.status)) {
    return { ok: false, error: `Cannot check in from ${booking.status}`, code: "STATE" };
  }
  const unassigned = booking.lines.filter((l) => !l.roomId);
  if (unassigned.length) {
    return {
      ok: false,
      error: "Assign rooms before check-in",
      code: "UNASSIGNED",
    };
  }
  const dirtyRooms: string[] = [];
  for (const line of booking.lines) {
    const room = store.rooms.find((r) => r.id === line.roomId);
    if (room && room.hkStatus === "dirty") {
      dirtyRooms.push(room.number);
      if (input.dirtyOverridePin) {
        room.hkStatus = "inspected";
      }
    }
  }
  if (dirtyRooms.length > 0 && !input.dirtyOverridePin) {
    return {
      ok: false,
      error: `Check-in disabled: room ${dirtyRooms.join(", ")} is dirty`,
      code: "DIRTY",
    };
  }

  booking.status = "checked_in";
  const dbCi = getDb();
  if (dbCi) {
    const persisted = await updateBookingStatusPersist(dbCi, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      status: "checked_in",
    });
    if (!persisted.ok) {
      booking.status = "confirmed";
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }
  ctx.audit({
    action: "reservations.checkIn",
    entityType: "booking",
    entityId: booking.id,
    after: dirtyRooms.length
      ? { dirtyOverride: true, dirtyRooms }
      : { status: "checked_in" },
  });
  ctx.emit({
    type: "stay.checked_in",
    aggregateType: "booking",
    aggregateId: booking.id,
    payload: {
      confirmationNo: booking.confirmationNo,
      dirtyOverride: dirtyRooms.length > 0,
    },
  });
  void notifyStayLifecycleAlert({
    propertyId: input.propertyId,
    kind: "guest_check_in",
    booking,
  }).catch(() => {
    /* never fail check-in on Telegram */
  });
  return { ok: true, data: { bookingId: booking.id, status: "checked_in" } };
});

/** Undo check-in — restores confirmed; voids package room/meal lines (append-only reversals). */
registerCommand("reservations.revertCheckIn", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("desk", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (booking.status !== "checked_in") {
    if (booking.status === "confirmed") {
      return { ok: true, data: { bookingId: booking.id, status: "confirmed", idempotent: true } };
    }
    return {
      ok: false,
      error: `Cannot revert check-in from ${booking.status}`,
      code: "STATE",
    };
  }

  const isPackageDesc = (desc: string) =>
    /^Room ·/i.test(desc) || /meal plan/i.test(desc) || /extra bed/i.test(desc);
  const folios = store.folios.filter((f) => f.bookingId === booking.id);
  let packageReversals = 0;
  {
    for (const folio of folios) {
      const lines = store.folioLines.filter(
        (l) =>
          l.folioId === folio.id &&
          l.sourceType !== "payment" &&
          l.sourceType !== "reversal" &&
          isPackageDesc(l.description),
      );
      for (const line of lines) {
        const already = store.folioLines.find(
          (l) => l.sourceType === "reversal" && l.sourceId === line.id,
        );
        if (already) continue;
        const voided = await voidLineWithReversalCore(
          {
            propertyId: input.propertyId,
            folioId: folio.id,
            lineId: line.id,
            reason: "Revert check-in · package reversal",
            idempotencyKey: crypto.randomUUID(),
          },
          ctx,
        );
        if (!voided.ok) return voided;
        packageReversals += 1;
      }
    }
  }

  booking.status = "confirmed";
  const db = getDb();
  if (db) {
    const persisted = await updateBookingStatusPersist(db, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      status: "confirmed",
    });
    if (!persisted.ok) {
      booking.status = "checked_in";
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }
  ctx.audit({
    action: "reservations.revertCheckIn",
    entityType: "booking",
    entityId: booking.id,
    after: { packageReversals },
  });
  ctx.emit({
    type: "stay.check_in_reverted",
    aggregateType: "booking",
    aggregateId: booking.id,
    payload: { confirmationNo: booking.confirmationNo, packageReversals },
  });
  return {
    ok: true,
    data: { bookingId: booking.id, status: "confirmed", packageReversals },
  };
});

registerCommand("reservations.updateNotes", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      notes: z.string().max(2000),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  const notes = input.notes.trim() || null;
  booking.notes = notes;
  const db = getDb();
  if (db) {
    const persisted = await updateBookingNotesPersist(db, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      notes,
    });
    if (!persisted.ok) {
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }
  ctx.audit({
    action: "reservations.updateNotes",
    entityType: "booking",
    entityId: booking.id,
  });
  return { ok: true, data: { bookingId: booking.id, notes: booking.notes } };
});

registerCommand("reservations.setBillingMode", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      billingMode: z.enum(["standard", "complementary", "room_foc", "no_bill"]),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };

  const prevMode = booking.billingMode ?? "standard";
  const prevLines = booking.lines.map((l) => ({ netAmount: l.netAmount, mealPlan: l.mealPlan }));
  booking.billingMode = input.billingMode;
  if (input.billingMode === "room_foc") {
    for (const line of booking.lines) line.netAmount = 0;
  }
  if (input.billingMode === "complementary") {
    const tag = "FOC complementary — do not issue tax invoice";
    const notes = booking.notes?.trim() ?? "";
    booking.notes = notes.includes("FOC complementary")
      ? notes
      : [notes, tag].filter(Boolean).join(" · ");
    for (const line of booking.lines) {
      line.netAmount = 0;
      line.mealPlan = "EP";
    }
  }

  const db = getDb();
  if (db) {
    const persisted = await updateBookingBillingModePersist(db, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      billingMode: input.billingMode,
      zeroPackageRate: input.billingMode === "complementary",
      zeroRoomRate: input.billingMode === "room_foc",
    });
    if (!persisted.ok) {
      booking.billingMode = prevMode;
      booking.lines.forEach((l, i) => {
        const prev = prevLines[i];
        if (prev) {
          l.netAmount = prev.netAmount;
          l.mealPlan = prev.mealPlan;
        }
      });
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
    if (
      input.billingMode === "complementary" &&
      booking.notes != null
    ) {
      const notesOk = await updateBookingNotesPersist(db, {
        propertyId: input.propertyId,
        bookingId: booking.id,
        notes: booking.notes,
      });
      if (!notesOk.ok) {
        return { ok: false, error: notesOk.error, code: "PERSIST" };
      }
    }
  }

  ctx.audit({
    action: "reservations.setBillingMode",
    entityType: "booking",
    entityId: booking.id,
    after: { billingMode: input.billingMode },
  });
  return {
    ok: true,
    data: {
      bookingId: booking.id,
      billingMode: booking.billingMode,
      notes: booking.notes ?? null,
    },
  };
});

registerCommand("reservations.checkOut", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("desk", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (booking.status !== "checked_in") {
    return { ok: false, error: `Cannot check out from ${booking.status}`, code: "STATE" };
  }

  const folios = store.folios
    .filter((f) => f.bookingId === booking.id)
    .map((f) => ({ payerType: f.payerType, balanceBtn: f.balance }));
  const gate = assertPersonalFolioCleared(folios);
  if (!gate.ok) {
    return {
      ok: false,
      error: `Personal folio Nu ${gate.personalBalanceBtn} — settle before checkout (gate Nu 0.50)`,
      code: "BALANCE",
      data: { personalBalanceBtn: gate.personalBalanceBtn },
    };
  }

  booking.status = "checked_out";
  for (const line of booking.lines) {
    if (line.roomId) {
      const room = store.rooms.find((r) => r.id === line.roomId);
      if (room) room.hkStatus = "dirty";
    }
  }
  for (const a of store.assignments) {
    if (a.bookingId === booking.id) a.active = false;
  }

  const dbCo = getDb();
  if (dbCo) {
    const persisted = await updateBookingStatusPersist(dbCo, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      status: "checked_out",
    });
    if (!persisted.ok) {
      booking.status = "checked_in";
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "reservations.checkOut",
    entityType: "booking",
    entityId: booking.id,
  });
  ctx.emit({
    type: "stay.checked_out",
    aggregateType: "booking",
    aggregateId: booking.id,
    payload: {},
  });
  void notifyStayLifecycleAlert({
    propertyId: input.propertyId,
    kind: "guest_check_out",
    booking,
  }).catch(() => {
    /* never fail check-out on Telegram */
  });
  return { ok: true, data: { bookingId: booking.id, status: "checked_out" } };
});

registerCommand("reservations.confirm", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("reservations", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (booking.status !== "held") {
    return { ok: false, error: `Not a hold (${booking.status})`, code: "STATE" };
  }
  booking.status = "confirmed";
  const dbConfirm = getDb();
  if (dbConfirm) {
    const persisted = await updateBookingStatusPersist(dbConfirm, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      status: "confirmed",
    });
    if (!persisted.ok) {
      booking.status = "held";
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }
  ctx.audit({
    action: "reservations.confirm",
    entityType: "booking",
    entityId: booking.id,
    after: { status: "confirmed" },
  });
  ctx.emit({
    type: "booking.confirmed",
    aggregateType: "booking",
    aggregateId: booking.id,
    payload: { confirmationNo: booking.confirmationNo },
  });
  return { ok: true, data: { bookingId: booking.id, status: "confirmed" } };
});

registerCommand("reservations.cancel", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("reservations", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (["checked_in", "checked_out", "cancelled"].includes(booking.status)) {
    return { ok: false, error: `Cannot cancel ${booking.status}`, code: "STATE" };
  }
  const priorStatus = booking.status;
  const priorAssign = store.assignments
    .filter((a) => a.bookingId === booking.id)
    .map((a) => ({ id: a.id, active: a.active }));
  const priorRoomIds = booking.lines.map((line) => line.roomId);
  booking.status = "cancelled";
  for (const a of store.assignments) {
    if (a.bookingId === booking.id) a.active = false;
  }
  for (const line of booking.lines) line.roomId = null;
  const dbCancel = getDb();
  if (dbCancel) {
    const persisted = await cancelBookingPersist({
      propertyId: input.propertyId,
      bookingId: booking.id,
    });
    if (!persisted.ok) {
      booking.status = priorStatus;
      for (const snap of priorAssign) {
        const row = store.assignments.find((a) => a.id === snap.id);
        if (row) row.active = snap.active;
      }
      booking.lines.forEach((line, i) => {
        line.roomId = priorRoomIds[i] ?? null;
      });
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }
  ctx.audit({
    action: "reservations.cancel",
    entityType: "booking",
    entityId: booking.id,
    after: { status: "cancelled" },
  });
  ctx.emit({
    type: "booking.cancelled",
    aggregateType: "booking",
    aggregateId: booking.id,
    payload: {},
  });
  return { ok: true, data: { bookingId: booking.id, status: "cancelled" } };
});

/** Pre-arrival rate / meal plan edit — durable booking_lines update. */
registerCommand("reservations.updateBookingLine", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      lineId: z.string().uuid(),
      nightlyNet: z.number().finite().min(0).max(10_000_000).optional(),
      mealPlan: z.enum(["EP", "CP", "MAP", "AP"]).optional(),
      /** Change room category before check-in (must belong to this property). */
      roomTypeId: z.string().uuid().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("reservations", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (input.nightlyNet == null && input.mealPlan == null && input.roomTypeId == null) {
    return { ok: false, error: "nightlyNet, mealPlan or roomTypeId required", code: "VALIDATION" };
  }

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (["cancelled", "no_show"].includes(booking.status)) {
    return { ok: false, error: `Cannot edit rate on ${booking.status}`, code: "STATE" };
  }
  const line = booking.lines.find((l) => l.id === input.lineId);
  if (!line) return { ok: false, error: "Booking line not found", code: "NOT_FOUND" };

  if (input.roomTypeId != null && input.roomTypeId !== line.roomTypeId) {
    if (!["confirmed", "held"].includes(booking.status)) {
      return { ok: false, error: "Category can only change before check-in — use room move", code: "STATE" };
    }
    const target = store.roomTypes.find(
      (t) => t.id === input.roomTypeId && t.propertyId === input.propertyId,
    );
    if (!target) return { ok: false, error: "Room category not found at this hotel", code: "NOT_FOUND" };
    const assigned = line.roomId ? store.rooms.find((r) => r.id === line.roomId) : null;
    if (assigned && assigned.roomTypeId !== input.roomTypeId) {
      return {
        ok: false,
        error: `Room ${assigned.number} is a different category — unassign it first`,
        code: "STATE",
      };
    }
  }

  const priorNet = line.netAmount;
  const priorMeal = line.mealPlan;
  const priorType = line.roomTypeId;
  if (input.nightlyNet != null) line.netAmount = input.nightlyNet;
  if (input.mealPlan != null) line.mealPlan = input.mealPlan;
  if (input.roomTypeId != null) line.roomTypeId = input.roomTypeId;

  const dbLine = getDb();
  if (dbLine) {
    const persisted = await updateBookingLinePersist(dbLine, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      lineId: line.id,
      netAmount: input.nightlyNet,
      mealPlan: input.mealPlan,
      roomTypeId: input.roomTypeId,
    });
    if (!persisted.ok) {
      line.netAmount = priorNet;
      line.mealPlan = priorMeal;
      line.roomTypeId = priorType;
      return {
        ok: false,
        error:
          persisted.error === "ROOM_TYPE_NOT_IN_PROPERTY"
            ? "Room category not found at this hotel"
            : persisted.error,
        code: persisted.error === "ROOM_TYPE_NOT_IN_PROPERTY" ? "NOT_FOUND" : "PERSIST",
      };
    }
  }

  ctx.audit({
    action: "reservations.updateBookingLine",
    entityType: "booking_line",
    entityId: line.id,
    before: { nightlyNet: priorNet, mealPlan: priorMeal, roomTypeId: priorType },
    after: {
      nightlyNet: line.netAmount,
      mealPlan: line.mealPlan,
      roomTypeId: line.roomTypeId,
    },
  });
  ctx.emit({
    type: "booking.line_updated",
    aggregateType: "booking",
    aggregateId: booking.id,
    payload: {
      lineId: line.id,
      nightlyNet: line.netAmount,
      mealPlan: line.mealPlan,
      roomTypeId: line.roomTypeId,
    },
  });
  return {
    ok: true,
    data: {
      bookingId: booking.id,
      lineId: line.id,
      nightlyNet: line.netAmount,
      mealPlan: line.mealPlan,
      roomTypeId: line.roomTypeId,
    },
  };
});

registerCommand("guests.upsert", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      guestId: z.string().uuid().optional(),
      fullName: z.string().min(1),
      nationality: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().optional(),
      vip: z.boolean().optional(),
      passportOrCid: z.string().min(4).max(64).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("guests", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  let guest = input.guestId
    ? store.guests.find((g) => g.id === input.guestId && g.propertyId === input.propertyId)
    : undefined;
  if (guest) {
    guest.fullName = input.fullName;
    if (input.nationality !== undefined) guest.nationality = input.nationality;
    if (input.phone !== undefined) guest.phone = input.phone;
    if (input.email !== undefined) guest.email = input.email;
    if (input.vip !== undefined) guest.vip = input.vip;
    if (input.passportOrCid !== undefined) guest.passportOrCid = input.passportOrCid;
  } else {
    guest = {
      id: crypto.randomUUID(),
      propertyId: input.propertyId,
      fullName: input.fullName,
      nationality: input.nationality ?? null,
      phone: input.phone ?? null,
      email: input.email ?? null,
      vip: input.vip ?? false,
      passportOrCid: input.passportOrCid ?? null,
    };
    store.guests.push(guest);
  }
  const db = getDb();
  if (db) {
    const persisted = await upsertGuestPersist(db, {
      propertyId: input.propertyId,
      guestId: guest.id,
      fullName: guest.fullName,
      nationality: guest.nationality,
      phone: guest.phone,
      email: guest.email,
      vip: guest.vip,
      passportOrCid: guest.passportOrCid ?? null,
    });
    if (!persisted.ok) {
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }
  if (guest.vip) {
    ctx.emit({
      type: "guest.vip_flagged",
      aggregateType: "guest",
      aggregateId: guest.id,
      payload: {},
    });
  }
  ctx.audit({
    action: "guests.upsert",
    entityType: "guest",
    entityId: guest.id,
    after: guest,
  });
  return { ok: true, data: guest };
});

registerCommand("reservations.updateGuestRoster", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      guestName: z.string().min(1).max(160).optional(),
      passportOrCid: z.string().max(64).optional(),
      nationality: z.string().max(80).optional(),
      companionName: z.string().max(160).nullable().optional(),
      companionPassportOrCid: z.string().max(64).nullable().optional(),
      companionNationality: z.string().max(80).nullable().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("guests", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };

  const guestName = (input.guestName?.trim() || booking.guestName).trim();
  if (!guestName) {
    return { ok: false, error: "Guest name is required", code: "VALIDATION" };
  }

  let passportOrCid: string | null | undefined = undefined;
  if (input.passportOrCid !== undefined) {
    const rawId = input.passportOrCid.trim();
    if (!rawId || /^pending$/i.test(rawId) || /^PARTY:/i.test(rawId)) {
      passportOrCid = rawId || null;
    } else if (rawId.length < 4) {
      return {
        ok: false,
        error: "Passport / CID must be at least 4 characters",
        code: "VALIDATION",
      };
    } else {
      passportOrCid = rawId;
    }
  }

  const nationality =
    input.nationality !== undefined
      ? input.nationality.trim() || null
      : undefined;

  let guest = booking.guestId
    ? store.guests.find((g) => g.id === booking.guestId && g.propertyId === input.propertyId)
    : undefined;
  if (guest) {
    guest.fullName = guestName;
    if (nationality !== undefined) guest.nationality = nationality;
    if (passportOrCid !== undefined) guest.passportOrCid = passportOrCid;
  } else {
    guest = {
      id: crypto.randomUUID(),
      propertyId: input.propertyId,
      fullName: guestName,
      nationality: nationality ?? null,
      phone: null,
      email: null,
      vip: false,
      passportOrCid: passportOrCid ?? null,
    };
    store.guests.push(guest);
  }

  booking.guestId = guest.id;
  booking.guestName = guestName;

  if (input.companionName !== undefined) {
    const name = input.companionName?.trim() || null;
    booking.companionName = name;
    if (!name) {
      booking.companionPassportOrCid = null;
      booking.companionNationality = null;
    }
  }
  if (input.companionPassportOrCid !== undefined && booking.companionName) {
    const cid = input.companionPassportOrCid?.trim() || null;
    if (cid && cid.length < 4) {
      return {
        ok: false,
        error: "Companion passport / CID must be at least 4 characters",
        code: "VALIDATION",
      };
    }
    booking.companionPassportOrCid = cid;
  }
  if (input.companionNationality !== undefined && booking.companionName) {
    booking.companionNationality =
      input.companionNationality?.trim() || null;
  }

  const db = getDb();
  if (db) {
    const guestPersisted = await upsertGuestPersist(db, {
      propertyId: input.propertyId,
      guestId: guest.id,
      fullName: guest.fullName,
      nationality: guest.nationality,
      phone: guest.phone,
      email: guest.email,
      vip: guest.vip,
      passportOrCid: guest.passportOrCid ?? null,
    });
    if (!guestPersisted.ok) {
      return { ok: false, error: guestPersisted.error, code: "PERSIST" };
    }
    const rosterPersisted = await updateBookingGuestRosterPersist(db, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      guestId: guest.id,
      companionName: booking.companionName ?? null,
      companionPassportOrCid: booking.companionPassportOrCid ?? null,
      companionNationality: booking.companionNationality ?? null,
    });
    if (!rosterPersisted.ok) {
      return { ok: false, error: rosterPersisted.error, code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "reservations.updateGuestRoster",
    entityType: "booking",
    entityId: booking.id,
    after: {
      guestId: guest.id,
      guestName,
      companionName: booking.companionName ?? null,
    },
  });
  return {
    ok: true,
    data: {
      bookingId: booking.id,
      guestId: guest.id,
      guestName,
      passportOrCid: guest.passportOrCid ?? null,
      nationality: guest.nationality,
      companionName: booking.companionName ?? null,
      companionPassportOrCid: booking.companionPassportOrCid ?? null,
      companionNationality: booking.companionNationality ?? null,
    },
  };
});

registerCommand("groups.create", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      name: z.string().min(1),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("groups", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const row = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    name: input.name,
    agentId: null as string | null,
  };
  const db = getDb();
  if (db) {
    try {
      await queryParams(
        `INSERT INTO v2.groups (id, property_id, name, agent_id)
         VALUES ($1::uuid, $2::uuid, $3, $4::uuid)`,
        [row.id, row.propertyId, row.name, row.agentId],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `GROUP_PERSIST_FAILED: ${msg}`, code: "PERSIST" };
    }
  }
  store.groups.push(row);
  ctx.emit({
    type: "group.block_created",
    aggregateType: "group",
    aggregateId: row.id,
    payload: { name: row.name },
  });
  return { ok: true, data: row };
});

registerCommand("groups.rename", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      groupId: z.string().uuid(),
      name: z.string().trim().min(1).max(160),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("groups", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  let before: string | null =
    store.groups.find((g) => g.id === input.groupId && g.propertyId === input.propertyId)?.name ??
    null;
  let agentId: string | null = null;
  const db = getDb();
  if (db) {
    try {
      const rows = await queryParams<{ before: string; agent_id: string | null }>(
        `WITH prev AS (
           SELECT id, name FROM v2.groups
            WHERE id = $1::uuid AND property_id = $2::uuid
            FOR UPDATE
         )
         UPDATE v2.groups g
            SET name = $3, version = g.version + 1
           FROM prev
          WHERE g.id = prev.id
         RETURNING prev.name AS before, g.agent_id::text AS agent_id`,
        [input.groupId, input.propertyId, input.name],
      );
      const row = rows[0];
      if (!row) return { ok: false, error: "Group not found for this property", code: "NOT_FOUND" };
      before = row.before;
      agentId = row.agent_id;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[groups.rename] persist failed", { groupId: input.groupId, err: msg });
      return { ok: false, error: `GROUP_RENAME_FAILED: ${msg}`, code: "PERSIST" };
    }
  } else if (before === null) {
    return { ok: false, error: "Group not found for this property", code: "NOT_FOUND" };
  }

  const idx = store.groups.findIndex(
    (g) => g.id === input.groupId && g.propertyId === input.propertyId,
  );
  if (idx >= 0) store.groups[idx] = { ...store.groups[idx]!, name: input.name };
  else
    store.groups.push({
      id: input.groupId,
      propertyId: input.propertyId,
      name: input.name,
      agentId,
    });

  ctx.audit({
    action: "groups.rename",
    entityType: "group",
    entityId: input.groupId,
    before: { name: before },
    after: { name: input.name },
  });
  ctx.emit({
    type: "group.renamed",
    aggregateType: "group",
    aggregateId: input.groupId,
    payload: { name: input.name },
  });
  return { ok: true, data: { groupId: input.groupId, name: input.name } };
});

const uuidSchema = z.string().uuid();
function isUuid(v: string | undefined): v is string {
  return uuidSchema.safeParse(v).success;
}

registerCommand("night_audit.run", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("night_audit", "run")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) {
    if (!denied.ok && denied.code === "FORBIDDEN") {
      return {
        ok: false,
        code: "FORBIDDEN",
        error: `This login cannot close the day (role ${ctx.actor.role}). Night audit needs GM, owner, property admin, FO manager, or night auditor.`,
      };
    }
    return denied;
  }

  const prop = store.ensureDemoProperty(input.propertyId);
  const businessDate = prop.currentBusinessDate;

  const already = store.auditRuns.find(
    (a) => a.propertyId === input.propertyId && a.businessDate === businessDate,
  );
  if (already) {
    return { ok: true, data: { businessDate, status: "already_closed", idempotent: true } };
  }

  const inHouse = store.bookings.filter(
    (b) => b.propertyId === input.propertyId && b.status === "checked_in",
  );
  const financeFn = commandHandlers.get("finance.postCharge");
  if (!financeFn) {
    return { ok: false, error: "finance.postCharge unavailable", code: "INTERNAL" };
  }
  let posted = 0;
  for (const booking of inHouse) {
    if (!(booking.checkIn <= businessDate && businessDate < booking.checkOut)) continue;
    const useMaster =
      Boolean(booking.groupId) || booking.source === "agent_portal";
    const agencyFolio = store.folios.find(
      (f) => f.bookingId === booking.id && f.payerType === "agent" && f.status === "open",
    );
    const guestFolio = store.folios.find(
      (f) => f.bookingId === booking.id && f.payerType === "guest" && f.status === "open",
    );
    const folio =
      useMaster && agencyFolio ? agencyFolio : guestFolio ?? agencyFolio;
    if (!folio) continue;
    const stream = folio.payerType === "agent" ? "master" : "personal";
    /* Desk posts the whole package at check-in — count those nights on either folio. */
    const bookingFolioIds = new Set(
      store.folios.filter((f) => f.bookingId === booking.id).map((f) => f.id),
    );
    const alreadyNet = roomNightNetForDate(store.folioLines, bookingFolioIds, businessDate);
    const desc = `Night audit room · ${businessDate}`;
    const scheduled = booking.lines.map((l) => ({
      id: l.id,
      netAmount: scheduledRoomNet(l, businessDate, booking.billingMode),
    }));
    for (const line of bookingLinesNeedingRoomNight(scheduled, alreadyNet)) {
      /* A reversed earlier audit post for this night must not block a fresh one. */
      let generation = 0;
      for (;;) {
        const key = nightAuditRoomIdempotencyKey(line.id, businessDate, generation);
        const prior = store.folioLines.find((l) => l.idempotencyKey === key);
        if (!prior || !findReversalOf(store.folioLines, prior)) break;
        generation += 1;
      }
      const charged = await financeFn(
        {
          propertyId: input.propertyId,
          folioId: folio.id,
          description: desc,
          netAmount: line.netAmount,
          kind: "room",
          stream,
          serviceDate: businessDate,
          idempotencyKey: nightAuditRoomIdempotencyKey(line.id, businessDate, generation),
        },
        ctx,
      );
      if (!charged.ok) return charged;
      posted += 1;
    }
  }

  const holds = store.bookings.filter(
    (b) =>
      b.propertyId === input.propertyId &&
      b.status === "held" &&
      b.checkIn <= businessDate,
  );
  const noShows = store.bookings.filter(
    (b) =>
      b.propertyId === input.propertyId &&
      b.status === "confirmed" &&
      b.checkIn <= businessDate,
  );

  const dbStatus = getDb();
  if (dbStatus) {
    const transitions = [
      ...holds.map((b) => ({ id: b.id, status: "expired" })),
      ...noShows.map((b) => ({ id: b.id, status: "no_show" })),
    ];
    for (const t of transitions) {
      const persisted = await updateBookingStatusPersist(dbStatus, {
        propertyId: input.propertyId,
        bookingId: t.id,
        status: t.status,
      });
      if (!persisted.ok) {
        return {
          ok: false,
          code: "PERSIST",
          error: `${persisted.error}: could not mark booking ${t.status === "no_show" ? "no-show" : "expired"}; day not closed`,
        };
      }
    }
  }

  for (const h of holds) h.status = "expired";
  for (const n of noShows) {
    n.status = "no_show";
    ctx.emit({
      type: "audit.no_show",
      aggregateType: "booking",
      aggregateId: n.id,
      payload: {},
    });
  }

  const [y, m, d] = businessDate.split("-").map(Number);
  const next = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + 1));
  let nextDate = next.toISOString().slice(0, 10);
  let snapshotId: string | null = null;

  const dbAudit = getDb();
  if (dbAudit) {
    const closed = await closeBusinessDayPersist(dbAudit, {
      propertyId: input.propertyId,
      businessDate,
      actorStaffId: isUuid(ctx.actor.staffId) ? ctx.actor.staffId : null,
    });
    if (!closed.ok) {
      if (closed.error === "BUSINESS_DATE_MISMATCH") {
        return {
          ok: false,
          code: "STATE",
          error: `Business date out of sync: desk shows ${businessDate}, database is on ${closed.currentBusinessDate ?? "unknown"}. Refresh the desk and run night audit again.`,
        };
      }
      return { ok: false, error: closed.error, code: "PERSIST" };
    }
    nextDate = closed.nextDate;
    snapshotId = closed.snapshotId;
    if (snapshotId) {
      const header = await queryParams<{ name: string; tpn: string | null }>(
        `SELECT name, tpn FROM v2.properties WHERE id = $1::uuid`,
        [input.propertyId],
      );
      const { sealNightAuditPack } = await import("./reports/pack.js");
      const sealed = await sealNightAuditPack({
        propertyId: input.propertyId,
        businessDate,
        snapshotId,
        property: { id: input.propertyId, name: header[0]?.name ?? "Hotel", tpn: header[0]?.tpn ?? null },
      });
      if (!sealed.ok) {
        /* The day is already closed and the snapshot is frozen. The pack can be
           exported live from Reports; failing the close here would invite a re-run. */
        console.error("[night-audit] pack seal failed", {
          propertyId: input.propertyId,
          businessDate,
          snapshotId,
          error: sealed.error,
        });
      }
    }
  }

  prop.currentBusinessDate = nextDate;
  /* Stays moved from a date: the line follows tonight's room after the roll. */
  for (const b of store.bookings) {
    if (b.propertyId !== input.propertyId || b.status !== "checked_in") continue;
    for (const l of b.lines) {
      const roomId = currentRoomForLine(
        store.assignments.filter((a) => a.bookingLineId === l.id && a.active),
        nextDate,
      );
      if (roomId) l.roomId = roomId;
    }
  }
  store.auditRuns.push({
    propertyId: input.propertyId,
    businessDate,
    status: "completed",
  });

  ctx.emit({
    type: "audit.room_night_posted",
    aggregateType: "business_date",
    aggregateId: input.propertyId,
    payload: { businessDate, posted },
  });
  ctx.emit({
    type: "audit.day_closed",
    aggregateType: "business_date",
    aggregateId: input.propertyId,
    payload: { businessDate, nextDate },
  });
  ctx.audit({
    action: "night_audit.run",
    entityType: "business_date",
    after: {
      businessDate,
      nextDate,
      posted,
      noShows: noShows.length,
      expired: holds.length,
      snapshotId,
    },
  });

  return {
    ok: true,
    data: {
      businessDate,
      nextDate,
      postedNights: posted,
      noShows: noShows.length,
      expiredHolds: holds.length,
      snapshotId,
      status: "closed",
      /* RRCO boundary: night audit never issues INV or flips paid. */
      issuedFiscalDocs: 0,
      markedFiscalPaid: 0,
      mutatedFiscalAmounts: 0,
    },
  };
});
