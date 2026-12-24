import { deskPinError, homeRouteForDeskRole, quoteNight, permission, type RateEntryMode } from "@hos-v2/domain";
import {
  createRoomPersist,
  getDb,
  queryParams,
  updateRoomPersist,
  updateRoomTypePersist,
  upsertRoomTypePersist,
} from "@hos-v2/db";
import { hashPin, verifyPin } from "./auth-pin.js";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import {
  hhmm,
  propertyProfilePatchSchema,
  syncPropertyFromDb,
  updatePropertyProfile,
  type PropertyProfile,
} from "../platform/property-sync.js";
import { registerCommand } from "./registry.js";

function datesInclusive(from: string, to: string): string[] {
  const out: string[] = [];
  const cur = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  while (cur <= end) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

const upsertRoomTypeSchema = z.object({
  propertyId: z.string().uuid(),
  code: z.string().min(1).max(32),
  name: z.string().min(1),
  baseOccupancy: z.number().int().positive().default(2),
  idempotencyKey: idempotencyKeySchema,
});

registerCommand("settings.upsertRoomType", async (raw, ctx) => {
  const input = upsertRoomTypeSchema.parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("settings", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  store.ensureDemoProperty(input.propertyId);
  const db = getDb();
  let id: string;
  if (db) {
    /* Postgres owns the id — keyed by (property_id, code), never a client-supplied UUID. */
    const persisted = await upsertRoomTypePersist(db, {
      propertyId: input.propertyId,
      code: input.code,
      name: input.name,
      baseOccupancy: input.baseOccupancy,
    });
    if (!persisted.ok) return { ok: false, error: persisted.error, code: "PERSIST" };
    id = persisted.id;
  } else {
    id =
      store.roomTypes.find((r) => r.propertyId === input.propertyId && r.code === input.code)?.id ??
      crypto.randomUUID();
  }
  const row = {
    id,
    propertyId: input.propertyId,
    code: input.code,
    name: input.name,
    baseOccupancy: input.baseOccupancy,
  };
  const existing = store.roomTypes.find((t) => t.id === id && t.propertyId === input.propertyId);
  if (existing) Object.assign(existing, row);
  else store.roomTypes.push(row);

  ctx.audit({
    action: "settings.upsertRoomType",
    entityType: "room_type",
    entityId: id,
    after: row,
  });
  ctx.emit({
    type: "room.created",
    aggregateType: "room_type",
    aggregateId: id,
    payload: { code: input.code, name: input.name },
  });
  return { ok: true, data: row };
});

function normalizeRoomTypeCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_")
    .slice(0, 32);
}

const ROOM_TYPE_UPDATE_ERRORS: Record<string, string> = {
  ROOM_TYPE_NOT_IN_PROPERTY: "Category not found in this hotel",
  ROOM_TYPE_CODE_TAKEN: "That category code is already used",
};

registerCommand("settings.updateRoomType", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      roomTypeId: z.string().uuid(),
      code: z.string().min(1).max(32),
      name: z.string().trim().min(1).max(80),
      baseOccupancy: z.number().int().min(1).max(20),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("settings", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const cachedType = store.roomTypes.find(
    (t) => t.id === input.roomTypeId && t.propertyId === input.propertyId,
  );
  const typedCode = input.code.trim();
  const code =
    cachedType && cachedType.code.toLowerCase() === typedCode.toLowerCase()
      ? cachedType.code
      : normalizeRoomTypeCode(input.code);
  const name = input.name.trim();
  if (!code) return { ok: false, error: "Category code is required", code: "INVALID" };

  store.ensureDemoProperty(input.propertyId);
  const db = getDb();
  if (db) {
    const persisted = await updateRoomTypePersist(db, {
      propertyId: input.propertyId,
      roomTypeId: input.roomTypeId,
      code,
      name,
      baseOccupancy: input.baseOccupancy,
    });
    if (!persisted.ok) {
      return {
        ok: false,
        error: ROOM_TYPE_UPDATE_ERRORS[persisted.error] ?? persisted.error,
        code: persisted.error === "FO_ROOM_TYPE_UPDATE_FAILED" ? "PERSIST" : "CONFLICT",
      };
    }
  } else {
    const current = store.roomTypes.find(
      (t) => t.id === input.roomTypeId && t.propertyId === input.propertyId,
    );
    if (!current) {
      return { ok: false, error: ROOM_TYPE_UPDATE_ERRORS.ROOM_TYPE_NOT_IN_PROPERTY!, code: "NOT_FOUND" };
    }
    const clash = store.roomTypes.some(
      (t) => t.propertyId === input.propertyId && t.code === code && t.id !== input.roomTypeId,
    );
    if (clash) {
      return { ok: false, error: ROOM_TYPE_UPDATE_ERRORS.ROOM_TYPE_CODE_TAKEN!, code: "CONFLICT" };
    }
  }

  const cached = store.roomTypes.find(
    (t) => t.id === input.roomTypeId && t.propertyId === input.propertyId,
  );
  const before = cached
    ? { code: cached.code, name: cached.name, baseOccupancy: cached.baseOccupancy }
    : null;
  const row = {
    id: input.roomTypeId,
    propertyId: input.propertyId,
    code,
    name,
    baseOccupancy: input.baseOccupancy,
  };
  if (cached) Object.assign(cached, row);
  else store.roomTypes.push(row);

  ctx.audit({
    action: "settings.updateRoomType",
    entityType: "room_type",
    entityId: input.roomTypeId,
    before,
    after: row,
  });
  ctx.emit({
    type: "room.created",
    aggregateType: "room_type",
    aggregateId: input.roomTypeId,
    payload: { code, name },
  });
  return { ok: true, data: row };
});

registerCommand("settings.createRoom", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      roomTypeId: z.string().uuid(),
      number: z.string().min(1),
      floor: z.string().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("settings", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const typeOk = store.roomTypes.some(
    (t) => t.id === input.roomTypeId && t.propertyId === input.propertyId,
  );
  if (!typeOk) return { ok: false, error: "Unknown room type", code: "NOT_FOUND" };

  const dup = store.rooms.find(
    (r) => r.propertyId === input.propertyId && r.number === input.number,
  );
  if (dup) {
    return { ok: true, data: dup };
  }

  const row = {
    id: crypto.randomUUID() as string,
    propertyId: input.propertyId,
    roomTypeId: input.roomTypeId,
    number: input.number,
    floor: input.floor ?? null,
    hkStatus: "clean",
  };

  const db = getDb();
  if (db) {
    const persisted = await createRoomPersist(db, {
      propertyId: row.propertyId,
      roomTypeId: row.roomTypeId,
      number: row.number,
      floor: row.floor,
      hkStatus: row.hkStatus,
    });
    if (!persisted.ok) return { ok: false, error: persisted.error, code: "PERSIST" };
    row.id = persisted.id;
  }
  store.rooms.push(row);

  ctx.audit({
    action: "settings.createRoom",
    entityType: "room",
    entityId: row.id,
    after: row,
  });
  return { ok: true, data: row };
});

const ROOM_UPDATE_ERRORS: Record<string, string> = {
  ROOM_NOT_IN_PROPERTY: "Room not found in this hotel",
  ROOM_NUMBER_TAKEN: "That room number is already used",
  ROOM_TYPE_NOT_IN_PROPERTY: "Category not found in this hotel",
  ROOM_CATEGORY_ASSIGNED: "Unassign this room from its stay before changing category",
};

registerCommand("settings.updateRoom", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      roomId: z.string().uuid(),
      number: z
        .string()
        .trim()
        .min(1)
        .max(20)
        .regex(/^[A-Za-z0-9][A-Za-z0-9 ./-]*$/, "Use letters, digits, space, dot, slash or dash"),
      floor: z.string().trim().max(40).nullable(),
      roomTypeId: z.string().uuid().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("settings", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const floor = input.floor || null;
  const cached = store.rooms.find(
    (r) => r.id === input.roomId && r.propertyId === input.propertyId,
  );
  const db = getDb();
  let nextTypeId = input.roomTypeId ?? cached?.roomTypeId;
  if (db) {
    const persisted = await updateRoomPersist(db, {
      propertyId: input.propertyId,
      roomId: input.roomId,
      number: input.number,
      floor,
      roomTypeId: input.roomTypeId,
    });
    if (!persisted.ok) {
      return {
        ok: false,
        error: ROOM_UPDATE_ERRORS[persisted.error] ?? persisted.error,
        code: persisted.error === "FO_ROOM_UPDATE_FAILED" ? "PERSIST" : "CONFLICT",
      };
    }
    nextTypeId = persisted.roomTypeId;
  } else {
    if (!cached) return { ok: false, error: ROOM_UPDATE_ERRORS.ROOM_NOT_IN_PROPERTY!, code: "NOT_FOUND" };
    const clash = store.rooms.some(
      (r) => r.propertyId === input.propertyId && r.number === input.number && r.id !== input.roomId,
    );
    if (clash) return { ok: false, error: ROOM_UPDATE_ERRORS.ROOM_NUMBER_TAKEN!, code: "CONFLICT" };
    if (input.roomTypeId && input.roomTypeId !== cached.roomTypeId) {
      const typeOk = store.roomTypes.some(
        (t) => t.id === input.roomTypeId && t.propertyId === input.propertyId,
      );
      if (!typeOk) {
        return { ok: false, error: ROOM_UPDATE_ERRORS.ROOM_TYPE_NOT_IN_PROPERTY!, code: "NOT_FOUND" };
      }
      const assigned = store.assignments.some(
        (a) => a.propertyId === input.propertyId && a.roomId === input.roomId && a.active,
      );
      if (assigned) {
        return { ok: false, error: ROOM_UPDATE_ERRORS.ROOM_CATEGORY_ASSIGNED!, code: "CONFLICT" };
      }
      nextTypeId = input.roomTypeId;
    } else {
      nextTypeId = cached.roomTypeId;
    }
  }

  const before = cached
    ? { number: cached.number, floor: cached.floor, roomTypeId: cached.roomTypeId }
    : null;
  if (cached) {
    cached.number = input.number;
    cached.floor = floor;
    if (nextTypeId) cached.roomTypeId = nextTypeId;
  }
  const after = {
    id: input.roomId,
    number: input.number,
    floor,
    roomTypeId: nextTypeId ?? cached?.roomTypeId ?? input.roomTypeId ?? null,
  };
  ctx.audit({
    action: "settings.updateRoom",
    entityType: "room",
    entityId: input.roomId,
    before,
    after,
  });
  return { ok: true, data: after };
});

registerCommand("settings.updateProperty", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      name: z.string().min(1).optional(),
      scRate: z.number().min(0).max(1).optional(),
      gstRate: z.number().min(0).max(1).optional(),
      gstEnabled: z.boolean().optional(),
      checkInTime: hhmm.optional(),
      checkOutTime: hhmm.optional(),
      profile: propertyProfilePatchSchema.optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const taxOnly =
    input.name === undefined &&
    input.profile === undefined &&
    input.checkInTime === undefined &&
    input.checkOutTime === undefined &&
    (input.scRate !== undefined || input.gstRate !== undefined || input.gstEnabled !== undefined);
  const settingsDenied = assertPermission(ctx.actor, permission("settings", "write"));
  const ratesDenied = taxOnly
    ? assertPermission(ctx.actor, permission("rates", "write"))
    : settingsDenied;
  const denied =
    (taxOnly ? (settingsDenied && ratesDenied ? settingsDenied : null) : settingsDenied) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const p = store.ensureDemoProperty(input.propertyId);
  if (input.name !== undefined) p.name = input.name;
  if (input.scRate !== undefined) p.scRate = input.scRate;
  if (input.gstRate !== undefined) p.gstRate = input.gstRate;
  if (input.gstEnabled !== undefined) p.gstEnabled = input.gstEnabled;
  if (input.checkInTime !== undefined) p.checkInTime = input.checkInTime;
  if (input.checkOutTime !== undefined) p.checkOutTime = input.checkOutTime;

  const db = getDb();
  let profile: PropertyProfile | null = null;
  if (db) {
    try {
      await queryParams(
        `UPDATE v2.properties
         SET name = $2,
             sc_rate = $3,
             gst_rate = $4,
             gst_enabled = $5,
             check_in_time = $6,
             check_out_time = $7,
             updated_at = now()
         WHERE id = $1::uuid`,
        [p.id, p.name, p.scRate, p.gstRate, p.gstEnabled, p.checkInTime, p.checkOutTime],
      );
      if (input.profile) {
        await updatePropertyProfile(queryParams, p.id, input.profile);
      }
      profile = (await syncPropertyFromDb(p.id))?.profile ?? null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[settings.updateProperty] persist failed", { propertyId: p.id, err: msg });
      return { ok: false, error: "PROPERTY_PERSIST_FAILED", code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "settings.updateProperty",
    entityType: "property",
    entityId: p.id,
    after: { ...p, profile },
  });
  if (input.scRate !== undefined || input.gstRate !== undefined || input.gstEnabled !== undefined) {
    ctx.emit({
      type: "settings.tax_changed",
      aggregateType: "property",
      aggregateId: p.id,
      payload: { scRate: p.scRate, gstRate: p.gstRate, gstEnabled: p.gstEnabled },
    });
  }
  return { ok: true, data: { ...p, profile } };
});

const invoiceDesignSchema = z
  .object({
    paper: z.enum(["a4", "80"]),
    showLogo: z.boolean(),
    showAddress: z.boolean(),
    showTpn: z.boolean(),
    showGstTpn: z.boolean(),
    showLicense: z.boolean(),
    showAccount: z.boolean(),
    showBankQr: z.boolean(),
    showEmail: z.boolean(),
    showSignatures: z.boolean(),
    footerNote: z.string().max(500),
    preparedByName: z.string().max(80).default(""),
    preparedByDesignation: z.string().max(80).default(""),
  })
  .strict();

const memoryInvoiceDesign = new Map<string, z.infer<typeof invoiceDesignSchema>>();

registerCommand("settings.invoiceDesignGet", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("settings", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const db = getDb();
  if (!db) {
    return { ok: true, data: { design: memoryInvoiceDesign.get(input.propertyId) ?? null } };
  }
  try {
    const rows = await queryParams<{ invoice_design: unknown }>(
      `SELECT invoice_design FROM v2.properties WHERE id = $1::uuid`,
      [input.propertyId],
    );
    return { ok: true, data: { design: rows[0]?.invoice_design ?? null } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[settings.invoiceDesignGet] failed", { propertyId: input.propertyId, err: msg });
    return { ok: false, error: "INVOICE_DESIGN_LOAD_FAILED", code: "PERSIST" };
  }
});

registerCommand("settings.invoiceDesignSave", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      design: invoiceDesignSchema,
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("settings", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const db = getDb();
  if (!db) {
    memoryInvoiceDesign.set(input.propertyId, input.design);
    return { ok: true, data: { design: input.design } };
  }
  try {
    await queryParams(
      `UPDATE v2.properties SET invoice_design = $2::jsonb, updated_at = now() WHERE id = $1::uuid`,
      [input.propertyId, JSON.stringify(input.design)],
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[settings.invoiceDesignSave] failed", { propertyId: input.propertyId, err: msg });
    return { ok: false, error: "INVOICE_DESIGN_SAVE_FAILED", code: "PERSIST" };
  }
  ctx.audit({
    action: "settings.invoiceDesignSave",
    entityType: "property",
    entityId: input.propertyId,
    after: input.design,
  });
  return { ok: true, data: { design: input.design } };
});

registerCommand("hr.createStaff", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      displayName: z.string().min(1),
      role: z.string().min(1),
      pin: z.string().min(4).max(8).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (input.pin) {
    const pinErr = deskPinError(input.pin);
    if (pinErr) return { ok: false, error: pinErr, code: "PIN" };
  }

  const row = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    displayName: input.displayName,
    role: input.role,
    pinSet: Boolean(input.pin),
    active: true,
  };
  store.staff.push(row);
  const db = getDb();
  if (db) {
    try {
      if (input.pin) {
        const taken = await staffPinTaken(input.propertyId, input.pin, null);
        if (taken) {
          store.staff = store.staff.filter((s) => s.id !== row.id);
          return { ok: false, error: "That PIN is already used by another staff member", code: "PIN_TAKEN" };
        }
      }
      const pinHash = input.pin ? hashPin(input.pin) : null;
      await queryParams(
        `INSERT INTO v2.staff (id, property_id, display_name, role, desk_role, home_route, pin_hash, pin_reset_required, pin_set_at, can_login, active)
         VALUES ($1::uuid, $2::uuid, $3, $4, $4, $5, $6, $7, CASE WHEN $6::text IS NULL THEN NULL ELSE now() END, true, true)
         ON CONFLICT (id) DO NOTHING`,
        [
          row.id,
          row.propertyId,
          row.displayName,
          row.role,
          homeRouteForDeskRole(row.role),
          pinHash,
          !input.pin,
        ],
      );
    } catch (err) {
      store.staff = store.staff.filter((s) => s.id !== row.id);
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `STAFF_PERSIST_FAILED: ${msg}`, code: "PERSIST" };
    }
  }
  ctx.audit({
    action: "hr.createStaff",
    entityType: "staff",
    entityId: row.id,
    after: { ...row, pin: undefined },
  });
  return { ok: true, data: row };
});

async function staffPinTaken(
  propertyId: string,
  pin: string,
  exceptStaffId: string | null,
): Promise<boolean> {
  const rows = await queryParams<{ id: string; pin_hash: string | null }>(
    `SELECT id::text, pin_hash
       FROM v2.staff
      WHERE property_id = $1::uuid
        AND active = true
        AND pin_hash IS NOT NULL
        AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [propertyId, exceptStaffId],
  );
  return rows.some((row) => verifyPin(pin, row.pin_hash));
}

registerCommand("hr.setStaffPin", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      staffId: z.string().uuid(),
      pin: z.string().min(4).max(8),
      role: z.string().min(1).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const pinErr = deskPinError(input.pin);
  if (pinErr) return { ok: false, error: pinErr, code: "PIN" };

  const staff = store.staff.find(
    (s) => s.id === input.staffId && s.propertyId === input.propertyId,
  );
  const db = getDb();
  if (db) {
    try {
      const taken = await staffPinTaken(input.propertyId, input.pin, input.staffId);
      if (taken) {
        return { ok: false, error: "That PIN is already used by another staff member", code: "PIN_TAKEN" };
      }
      const pinHash = hashPin(input.pin);
      const updated = await queryParams<{ id: string }>(
        `UPDATE v2.staff
         SET pin_hash = $1,
             pin_reset_required = false,
             pin_set_at = now(),
             can_login = true,
             role = COALESCE($2, role),
             desk_role = COALESCE($2, desk_role),
             version = version + 1
         WHERE id = $3::uuid AND property_id = $4::uuid
         RETURNING id`,
        [pinHash, input.role ?? null, input.staffId, input.propertyId],
      );
      if (updated.length === 0) {
        return { ok: false, error: "Staff not found", code: "NOT_FOUND" };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `STAFF_PIN_PERSIST_FAILED: ${msg}`, code: "PERSIST" };
    }
  } else if (!staff) {
    return { ok: false, error: "Staff not found", code: "NOT_FOUND" };
  }
  if (staff) {
    staff.pinSet = true;
    if (input.role) staff.role = input.role;
  }

  ctx.audit({
    action: "hr.setStaffPin",
    entityType: "staff",
    entityId: input.staffId,
    after: { role: input.role ?? staff?.role, pinSet: true },
  });
  ctx.emit({
    type: "staff.role_changed",
    aggregateType: "staff",
    aggregateId: input.staffId,
    payload: { role: staff?.role ?? input.role },
  });
  return {
    ok: true,
    data: staff ?? { id: input.staffId, propertyId: input.propertyId, role: input.role, pinSet: true },
  };
});

registerCommand("rates.createPlan", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      code: z.string().min(1),
      name: z.string().min(1),
      mealPlan: z.enum(["EP", "CP", "MAP", "AP"]).default("EP"),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const existing = store.ratePlans.find(
    (p) => p.propertyId === input.propertyId && p.code === input.code,
  );
  if (existing) return { ok: false, error: "Rate plan code exists", code: "CONFLICT" };

  const row = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    code: input.code,
    name: input.name,
    mealPlan: input.mealPlan,
    currency: "BTN",
  };
  const db = getDb();
  if (db) {
    try {
      await queryParams(
        `INSERT INTO v2.rate_plans (id, property_id, code, name, currency, meal_plan)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)`,
        [row.id, row.propertyId, row.code, row.name, row.currency, row.mealPlan],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/duplicate key|unique constraint/i.test(msg)) {
        return { ok: false, error: "Rate plan code exists", code: "CONFLICT" };
      }
      return { ok: false, error: `RATE_PLAN_PERSIST_FAILED: ${msg}`, code: "PERSIST" };
    }
  }
  store.ratePlans.push(row);
  ctx.audit({
    action: "rates.createPlan",
    entityType: "rate_plan",
    entityId: row.id,
    after: row,
  });
  return { ok: true, data: row };
});

registerCommand("rates.quoteNight", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      typedAmountBtn: z.number().nonnegative(),
      mode: z.enum(["net", "incl_sc", "all_in"]) as z.ZodType<RateEntryMode>,
      gstRate: z.number().min(0).max(1).optional(),
      serviceChargeRate: z.number().min(0).max(1).optional(),
      scApplicable: z.boolean().optional(),
      gstApplicable: z.boolean().optional(),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const p = store.ensureDemoProperty(input.propertyId);
  const breakdown = quoteNight(input.typedAmountBtn, input.mode, {
    gstRate: input.gstRate ?? (p.gstEnabled ? p.gstRate : 0),
    serviceChargeRate: input.serviceChargeRate ?? p.scRate,
    scApplicable: input.scApplicable,
    gstApplicable: input.gstApplicable ?? p.gstEnabled,
  });
  return { ok: true, data: breakdown };
});

registerCommand("rates.publishRange", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      ratePlanId: z.string().uuid(),
      roomTypeId: z.string().uuid(),
      fromDate: z.string(),
      toDate: z.string(),
      typedAmountBtn: z.number().nonnegative(),
      mode: z.enum(["net", "incl_sc", "all_in"]).default("net"),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const plan = store.ratePlans.find(
    (p) => p.id === input.ratePlanId && p.propertyId === input.propertyId,
  );
  const type = store.roomTypes.find(
    (t) => t.id === input.roomTypeId && t.propertyId === input.propertyId,
  );
  if (!plan || !type) {
    return { ok: false, error: "Rate plan or room type missing", code: "NOT_FOUND" };
  }

  const p = store.ensureDemoProperty(input.propertyId);
  const quoted = quoteNight(input.typedAmountBtn, input.mode, {
    gstRate: p.gstEnabled ? p.gstRate : 0,
    serviceChargeRate: p.scRate,
  });
  const days = datesInclusive(input.fromDate, input.toDate);
  const db = getDb();
  if (db && days.length > 0) {
    try {
      await queryParams(
        `INSERT INTO v2.rates (property_id, rate_plan_id, room_type_id, stay_date, net_amount)
         SELECT $1::uuid, $2::uuid, $3::uuid, d::date, $4::numeric(12,2)
         FROM unnest($5::text[]) AS d
         ON CONFLICT (rate_plan_id, room_type_id, stay_date) DO UPDATE
           SET net_amount = EXCLUDED.net_amount, version = v2.rates.version + 1`,
        [input.propertyId, input.ratePlanId, input.roomTypeId, quoted.amountBtn, days],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `RATES_PUBLISH_FAILED: ${msg}`, code: "PERSIST" };
    }
  }
  let upserted = 0;
  for (const stayDate of days) {
    const existing = store.rates.find(
      (r) =>
        r.ratePlanId === input.ratePlanId &&
        r.roomTypeId === input.roomTypeId &&
        r.stayDate === stayDate,
    );
    if (existing) {
      existing.netAmount = quoted.amountBtn;
    } else {
      store.rates.push({
        id: crypto.randomUUID(),
        propertyId: input.propertyId,
        ratePlanId: input.ratePlanId,
        roomTypeId: input.roomTypeId,
        stayDate,
        netAmount: quoted.amountBtn,
      });
    }
    upserted += 1;
  }

  ctx.audit({
    action: "rates.publishRange",
    entityType: "rate_plan",
    entityId: input.ratePlanId,
    after: { ...input, netAmount: quoted.amountBtn, days: upserted },
  });
  ctx.emit({
    type: "rate.changed",
    aggregateType: "rate_plan",
    aggregateId: input.ratePlanId,
    payload: {
      roomTypeId: input.roomTypeId,
      fromDate: input.fromDate,
      toDate: input.toDate,
      netAmount: quoted.amountBtn,
    },
  });
  return {
    ok: true,
    data: { published: upserted, netAmount: quoted.amountBtn, quote: quoted },
  };
});
