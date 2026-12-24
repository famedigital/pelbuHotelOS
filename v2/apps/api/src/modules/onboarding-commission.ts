/**
 * Hotel Commissioning Endpoint — persists the 8-step Innora Setup Wizard
 * directly to live Postgres (rooms, fiscal settings, food menu, bar/Duty Free
 * multi-UOM menu items, and travel agents).
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  normalizeActorRole,
  normalizeWizardDeptStaff,
  permission,
  roleAllows,
  wizardDeptStaffError,
  type WizardDeptStaffDraft,
} from "@hos-v2/domain";
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { hashPin, verifyPin } from "./auth-pin.js";
import {
  propertyProfilePatchSchema,
  syncPropertyFromDb,
  updatePropertyProfile,
} from "../platform/property-sync.js";
import { insertRateCard } from "./rate-cards.js";

const blockSchema = z.object({
  code: z.string().min(1).max(16),
  name: z.string().min(1).max(80),
  floors: z.number().int().min(1).max(20),
});

const roomTypeSchema = z.object({
  code: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  count: z.number().int().min(0).max(500),
  nightlyNet: z.number().min(0),
  blockCode: z.string().max(16).optional().nullable(),
});

const foodItemSchema = z.object({
  sku: z.string().min(1).max(64),
  name: z.string().min(1).max(160),
  category: z.string().min(1).max(80),
  price: z.number().min(0),
});

const liquorItemSchema = z.object({
  sku: z.string().min(1).max(64),
  name: z.string().min(1).max(160),
  category: z.string().min(1).max(80),
  pegMl: z.number().int().positive().nullable().optional(),
  pegPrice: z.number().min(0).nullable().optional(),
  bottlePrice: z.number().min(0),
});

const agentSchema = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  phone: z.string().max(120).optional().default(""),
  email: z.string().max(160).optional().default(""),
  website: z.string().max(240).optional().default(""),
});

const commissionBody = z.object({
  propertyId: z.string().uuid().optional(),
  idempotencyKey: z.string().uuid(),
  hotelName: z.string().min(1).max(160).optional(),
  floors: z.number().int().min(1).max(30).default(3),
  blocks: z.array(blockSchema).optional().default([]),
  scEnabled: z.boolean().default(true),
  bstEnabled: z.boolean().default(true),
  profile: propertyProfilePatchSchema.optional(),
  roomTypes: z.array(roomTypeSchema).default([]),
  foodItems: z.array(foodItemSchema).default([]),
  liquorItems: z.array(liquorItemSchema).default([]),
  agents: z.array(agentSchema).default([]),
  staff: z
    .array(
      z.object({
        role: z.string().min(1).max(32),
        displayName: z.string().min(1).max(80),
        pin: z.string().min(4).max(4),
      }),
    )
    .length(5),
});

type CommissionResult = {
  ok: true;
  propertyId: string;
  roomCount: number;
  roomsCreated: number;
  rateCardId: string | null;
  foodAdded: number;
  barAdded: number;
  agentsAdded: number;
  staffSaved: number;
  staff: Array<{ role: string; displayName: string; employeeCode: string }>;
};

class CommissionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** demo-hotel and e2e throwaway slugs may be re-commissioned while holding bookings. */
function isThrowawaySlug(slug: string): boolean {
  return slug === "demo-hotel" || slug.startsWith("e2e-");
}

export async function registerOnboardingCommissionRoutes(app: FastifyInstance) {
  app.post("/v1/onboarding/commission", async (req, reply) => {
    const gate = requireDb();
    if (!gate.ok) {
      return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    }

    const token = bearerToken(req.headers.authorization);
    const session = token ? verifyDeskToken(token) : null;
    if (!session) {
      return reply.code(401).send({ ok: false, error: "Sign in required" });
    }
    /* Hotel email login (pre-PIN) is the owner commissioning their own property. */
    const effectiveRole =
      session.role === "hotel_desk" || session.role === "owner" || session.role === "super_admin"
        ? "owner"
        : normalizeActorRole(session.deskRole || session.role);
    if (!roleAllows(effectiveRole, permission("settings", "write"))) {
      return reply.code(403).send({ ok: false, error: "Forbidden: settings.write" });
    }

    const parsed = commissionBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        ok: false,
        error: "Invalid commissioning payload",
        issues: parsed.error.issues,
      });
    }
    const staffError = wizardDeptStaffError(parsed.data.staff);
    if (staffError) {
      return reply.code(400).send({ ok: false, error: staffError });
    }

    const body = parsed.data;
    const propertyId = session.propertyId;
    if (body.propertyId && body.propertyId !== propertyId) {
      return reply.code(403).send({ ok: false, error: "Property mismatch" });
    }

    try {
      const result = await withSqlTransaction(async (tx) =>
        commissionInTransaction(tx, propertyId, body, session.staffId ?? session.role),
      );
      await syncPropertyFromDb(propertyId);
      return reply.send(result);
    } catch (err) {
      if (err instanceof CommissionError) {
        return reply.code(err.status).send({ ok: false, error: err.message });
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (/duplicate key|unique constraint/i.test(msg)) {
        const replay = await queryParams<{ result: CommissionResult }>(
          `SELECT result FROM v2.onboarding_commissions
            WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
          [propertyId, body.idempotencyKey],
        );
        if (replay[0]) return reply.send(replay[0].result);
      }
      req.log.error({ err, propertyId }, "[onboarding/commission]");
      return reply.code(500).send({ ok: false, error: "COMMISSION_FAILED" });
    }
  });
}

async function commissionInTransaction(
  tx: TxQueryFn,
  propertyId: string,
  body: z.infer<typeof commissionBody>,
  actor: string,
): Promise<CommissionResult> {
      const replay = await tx<{ result: CommissionResult }>(
        `SELECT result FROM v2.onboarding_commissions
          WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [propertyId, body.idempotencyKey],
      );
      if (replay[0]) return replay[0].result;

      const props = await tx<{ slug: string }>(
        `SELECT slug FROM v2.properties WHERE id = $1::uuid FOR UPDATE`,
        [propertyId],
      );
      const prop = props[0];
      if (!prop) throw new CommissionError("Property not found", 404);
      if (!isThrowawaySlug(prop.slug)) {
        const live = await tx<{ n: number }>(
          `SELECT count(*)::int AS n FROM v2.bookings WHERE property_id = $1::uuid`,
          [propertyId],
        );
        if ((live[0]?.n ?? 0) > 0) {
          throw new CommissionError(
            "This hotel already has reservations — the setup wizard only runs on a new, empty property.",
            409,
          );
        }
      }

      // 1. Update property identity, fiscal rates and print profile
      await tx(
        `UPDATE v2.properties
         SET name = COALESCE($2, name),
             sc_rate = $3,
             gst_rate = $4,
             gst_enabled = $5,
             version = version + 1
         WHERE id = $1::uuid`,
        [
          propertyId,
          body.hotelName?.trim() || null,
          body.scEnabled ? 0.1 : 0,
          body.bstEnabled ? 0.05 : 0,
          body.bstEnabled,
        ],
      );
      if (body.profile) await updatePropertyProfile(tx, propertyId, body.profile);

      // 2. Upsert room types & generate numbered rooms across single building or cottages/blocks
      let roomsCreated = 0;
      const activeTypes = body.roomTypes.filter((t) => t.count > 0);
      const blocks = body.blocks.filter((b) => b.code.trim() && b.floors > 0);
      const useBlocks = blocks.length > 0;
      const totalRooms = activeTypes.reduce((s, t) => s + t.count, 0);
      const perFloor = Math.max(1, Math.ceil(totalRooms / Math.max(1, body.floors)));
      let globalIdx = 0;
      const blockCounters = new Map<string, number>();
      const typeNets: { roomTypeId: string; nightlyNet: number }[] = [];

      for (const rt of activeTypes) {
        const cleanCode = rt.code.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_");
        const rtRows = await tx<{ id: string }>(
          `INSERT INTO v2.room_types (property_id, code, name, base_occupancy)
           VALUES ($1::uuid, $2, $3, 2)
           ON CONFLICT (property_id, code) DO UPDATE SET name = EXCLUDED.name
           RETURNING id::text AS id`,
          [propertyId, cleanCode, rt.name.trim()],
        );
        const rtId = rtRows[0]?.id;
        if (!rtId) throw new Error(`ROOM_TYPE_UPSERT_FAILED:${cleanCode}`);
        if (rt.nightlyNet > 0) typeNets.push({ roomTypeId: rtId, nightlyNet: Math.round(rt.nightlyNet) });

        for (let i = 0; i < rt.count; i++) {
          let roomNumber: string;
          let floorLabel: string;

          if (useBlocks) {
            const targetBlock =
              (rt.blockCode && blocks.find((b) => b.code.toUpperCase() === rt.blockCode!.toUpperCase())) ||
              blocks[globalIdx % blocks.length]!;
            const bCode = targetBlock.code.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "");
            const idxInBlock = blockCounters.get(bCode) ?? 0;
            blockCounters.set(bCode, idxInBlock + 1);
            const floorNum = (idxInBlock % targetBlock.floors) + 1;
            const seqOnFloor = Math.floor(idxInBlock / targetBlock.floors) + 1;
            roomNumber = `${bCode}-${floorNum}${String(seqOnFloor).padStart(2, "0")}`;
            floorLabel = `${targetBlock.name.trim()} · F${floorNum}`;
          } else {
            const floorNum = Math.floor(globalIdx / perFloor) + 1;
            const roomSeq = (globalIdx % perFloor) + 1;
            roomNumber = `${floorNum}${String(roomSeq).padStart(2, "0")}`;
            floorLabel = String(floorNum);
          }
          globalIdx++;

          const ins = await tx<{ id: string }>(
            `INSERT INTO v2.rooms (property_id, room_type_id, number, floor, hk_status)
             VALUES ($1::uuid, $2::uuid, $3, $4, 'clean')
             ON CONFLICT (property_id, number) DO NOTHING
             RETURNING id::text AS id`,
            [propertyId, rtId, roomNumber, floorLabel],
          );
          if (ins.length > 0) roomsCreated++;
        }
      }

      // 3. Seed selected Food Menu items (idempotent by property + name)
      let foodAdded = 0;
      for (const it of body.foodItems) {
        const station = it.category.toLowerCase().includes("cafe") || it.category.toLowerCase().includes("tea")
          ? "bar"
          : "kitchen";
        const exists = await tx<{ id: string }>(
          `SELECT id::text AS id FROM v2.menu_items
           WHERE property_id = $1::uuid AND lower(name) = lower($2) LIMIT 1`,
          [propertyId, it.name.trim()],
        );
        if (exists.length === 0) {
          await tx(
            `INSERT INTO v2.menu_items (property_id, name, category, net_price, active, station, sell_size, inventory_sku_code, sell_online)
             VALUES ($1::uuid, $2, $3, $4, true, $5, NULL, $6, true)`,
            [propertyId, it.name.trim(), it.category.trim(), it.price, station, it.sku],
          );
          foodAdded++;
        }
      }

      // 4. Seed selected Bar & Duty Free items (peg + bottle linked by inventory_sku_code)
      let barAdded = 0;
      for (const it of body.liquorItems) {
        if (it.pegMl && it.pegPrice && it.pegPrice > 0) {
          const pegName = `${it.name.trim()} · ${it.pegMl} ml`;
          const exPeg = await tx<{ id: string }>(
            `SELECT id::text AS id FROM v2.menu_items
             WHERE property_id = $1::uuid AND lower(name) = lower($2) LIMIT 1`,
            [propertyId, pegName],
          );
          if (exPeg.length === 0) {
            await tx(
              `INSERT INTO v2.menu_items (property_id, name, category, net_price, active, station, sell_size, inventory_sku_code, sell_online)
               VALUES ($1::uuid, $2, $3, $4, true, 'bar', 'pek', $5, true)`,
              [propertyId, pegName, it.category.trim(), it.pegPrice, it.sku],
            );
            barAdded++;
          }
        }
        const exBtl = await tx<{ id: string }>(
          `SELECT id::text AS id FROM v2.menu_items
           WHERE property_id = $1::uuid AND lower(name) = lower($2) LIMIT 1`,
          [propertyId, it.name.trim()],
        );
        if (exBtl.length === 0) {
          await tx(
            `INSERT INTO v2.menu_items (property_id, name, category, net_price, active, station, sell_size, inventory_sku_code, sell_online)
             VALUES ($1::uuid, $2, $3, $4, true, 'bar', 'bottle', $5, true)`,
            [propertyId, it.name.trim(), it.category.trim(), it.bottlePrice, it.sku],
          );
          barAdded++;
        }
      }

      // 5. Upsert selected Travel Agents (with code uniqueness safeguard per property)
      let agentsAdded = 0;
      const usedCodes = new Set<string>();
      for (const ag of body.agents) {
        let code = ag.code.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "") || "TA";
        let suffix = 1;
        const base = code;
        while (usedCodes.has(code)) {
          suffix++;
          code = `${base}${suffix}`;
        }
        usedCodes.add(code);

        const ins = await tx<{ id: string }>(
          `INSERT INTO v2.agents (property_id, name, code, phone, email, website)
           VALUES ($1::uuid, $2, $3, NULLIF($4,''), NULLIF($5,''), NULLIF($6,''))
           ON CONFLICT (property_id, code) DO UPDATE SET
             name = EXCLUDED.name,
             phone = COALESCE(EXCLUDED.phone, v2.agents.phone),
             email = COALESCE(EXCLUDED.email, v2.agents.email),
             website = COALESCE(EXCLUDED.website, v2.agents.website)
           RETURNING id::text AS id`,
          [propertyId, ag.name.trim(), code, ag.phone.trim(), ag.email.trim(), ag.website.trim()],
        );
        if (ins.length > 0) agentsAdded++;
      }

      // 6. PUBLIC rate card from the wizard's room nets (EP, peak + lean).
      let rateCardId: string | null = null;
      if (typeNets.length > 0) {
        const existing = await tx<{ id: string }>(
          `SELECT id::text FROM v2.rate_cards WHERE property_id = $1::uuid AND upper(code) = 'PUBLIC'`,
          [propertyId],
        );
        rateCardId =
          existing[0]?.id ??
          (await insertRateCard(tx, { propertyId, code: "PUBLIC", name: "Public / walk-in", kind: "public" }));
        for (const t of typeNets) {
          for (const season of ["peak", "lean"] as const) {
            await tx(
              `INSERT INTO v2.rate_card_cells
                 (property_id, rate_card_id, room_type_id, season, meal_plan, double_net, single_net, extra_net, child_net)
               VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'EP', $5, $5, 0, 0)
               ON CONFLICT (rate_card_id, room_type_id, season, meal_plan) DO UPDATE SET
                 double_net = EXCLUDED.double_net, single_net = EXCLUDED.single_net, updated_at = now()`,
              [propertyId, rateCardId, t.roomTypeId, season, t.nightlyNet],
            );
          }
        }
      }

      const staffSaved = await persistWizardDeptStaff(tx, propertyId, body.staff);

      const finalRooms = await tx<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM v2.rooms WHERE property_id = $1::uuid`,
        [propertyId],
      );

      const result: CommissionResult = {
        ok: true,
        propertyId,
        roomCount: finalRooms[0]?.cnt ?? totalRooms,
        roomsCreated,
        rateCardId,
        foodAdded,
        barAdded,
        agentsAdded,
        staffSaved: staffSaved.length,
        staff: staffSaved,
      };
      await tx(
        `INSERT INTO v2.onboarding_commissions (property_id, idempotency_key, result, actor)
         VALUES ($1::uuid, $2::uuid, $3::jsonb, $4)`,
        [propertyId, body.idempotencyKey, JSON.stringify(result), actor],
      );
      return result;
}

async function persistWizardDeptStaff(
  tx: TxQueryFn,
  propertyId: string,
  drafts: readonly WizardDeptStaffDraft[],
): Promise<Array<{ role: string; displayName: string; employeeCode: string }>> {
  const seats = normalizeWizardDeptStaff(drafts);
  const existing = await tx<{
    id: string;
    employee_code: string | null;
    pin_hash: string | null;
    active: boolean;
  }>(
    `SELECT id::text, employee_code, pin_hash, active
       FROM v2.staff
      WHERE property_id = $1::uuid
      FOR UPDATE`,
    [propertyId],
  );

  const saved: Array<{ role: string; displayName: string; employeeCode: string }> = [];

  for (const seat of seats) {
    const own = existing.find(
      (row) => (row.employee_code ?? "").trim().toUpperCase() === seat.employeeCode,
    );
    const taken = existing.some((row) => {
      if (!row.active || !row.pin_hash) return false;
      if (own && row.id === own.id) return false;
      return verifyPin(seat.pin, row.pin_hash);
    });
    if (taken) {
      throw new CommissionError(
        `${seat.label} PIN is already used by another staff member`,
        409,
      );
    }

    const pinHash = hashPin(seat.pin);
    if (own) {
      await tx(
        `UPDATE v2.staff
            SET display_name = $3,
                role = $4,
                desk_role = $4,
                home_route = $5,
                pin_hash = $6,
                pin_reset_required = false,
                pin_set_at = now(),
                can_login = true,
                active = true,
                version = version + 1
          WHERE id = $1::uuid AND property_id = $2::uuid`,
        [
          own.id,
          propertyId,
          seat.displayName,
          seat.deskRole,
          seat.homeRoute,
          pinHash,
        ],
      );
      own.pin_hash = pinHash;
      own.active = true;
    } else {
      const id = crypto.randomUUID();
      await tx(
        `INSERT INTO v2.staff
           (id, property_id, display_name, role, desk_role, employee_code, home_route,
            pin_hash, pin_reset_required, pin_set_at, can_login, active)
         VALUES ($1::uuid, $2::uuid, $3, $4, $4, $5, $6, $7, false, now(), true, true)`,
        [
          id,
          propertyId,
          seat.displayName,
          seat.deskRole,
          seat.employeeCode,
          seat.homeRoute,
          pinHash,
        ],
      );
      existing.push({
        id,
        employee_code: seat.employeeCode,
        pin_hash: pinHash,
        active: true,
      });
    }

    saved.push({
      role: seat.role,
      displayName: seat.displayName,
      employeeCode: seat.employeeCode,
    });
  }

  return saved;
}
