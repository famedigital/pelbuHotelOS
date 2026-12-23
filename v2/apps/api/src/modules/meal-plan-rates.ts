/**
 * Per-property meal-plan & extra-bed rates + persistent per-night `daily_plans`
 * on `v2.booking_lines` so Night 1 = MAP, Night 2 = CP survives refresh.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { queryParams, requireDb } from "@hos-v2/db";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { store } from "../platform/memory-store.js";

function authGuard(req: { headers: { authorization?: string } }) {
  const gate = requireDb();
  if (!gate.ok) return { ok: false as const, code: 503, error: "DATABASE_REQUIRED" };
  const token = bearerToken(req.headers.authorization);
  const session = token ? verifyDeskToken(token) : null;
  if (!session) return { ok: false as const, code: 401, error: "Sign in required" };
  return { ok: true as const, session };
}

const ratesBody = z.object({
  cpRatePerPax: z.number().min(0).max(50000),
  mapRatePerPax: z.number().min(0).max(50000),
  apRatePerPax: z.number().min(0).max(50000),
  extraBedRate: z.number().min(0).max(50000),
});

const dailyPlansBody = z.object({
  dailyPlans: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        mealPlan: z.enum(["EP", "CP", "MAP", "AP"]),
        nightlyNet: z.number().min(0).max(10_000_000),
        extraBed: z.boolean().optional(),
        focReason: z.string().trim().min(2).max(200).optional(),
      }),
    )
    .min(1),
});

export async function registerMealPlanRatesRoutes(app: FastifyInstance) {
  app.get("/v1/properties/meal-plan-rates", async (req, reply) => {
    const auth = authGuard(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const rows = await queryParams<{
      cp_rate_per_pax: string;
      map_rate_per_pax: string;
      ap_rate_per_pax: string;
      extra_bed_rate: string;
    }>(
      `SELECT cp_rate_per_pax::text, map_rate_per_pax::text, ap_rate_per_pax::text, extra_bed_rate::text
       FROM v2.properties
       WHERE id = $1::uuid`,
      [auth.session.propertyId],
    );
    const r = rows[0];
    return reply.send({
      ok: true,
      cpRatePerPax: Number(r?.cp_rate_per_pax ?? 450),
      mapRatePerPax: Number(r?.map_rate_per_pax ?? 950),
      apRatePerPax: Number(r?.ap_rate_per_pax ?? 1450),
      extraBedRate: Number(r?.extra_bed_rate ?? 1500),
    });
  });

  app.put("/v1/properties/meal-plan-rates", async (req, reply) => {
    const auth = authGuard(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const parsed = ratesBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "Invalid meal plan rates", issues: parsed.error.issues });
    }
    const b = parsed.data;
    await queryParams(
      `UPDATE v2.properties
       SET cp_rate_per_pax = $2,
           map_rate_per_pax = $3,
           ap_rate_per_pax = $4,
           extra_bed_rate = $5,
           version = version + 1
       WHERE id = $1::uuid`,
      [auth.session.propertyId, b.cpRatePerPax, b.mapRatePerPax, b.apRatePerPax, b.extraBedRate],
    );
    return reply.send({ ok: true, ...b });
  });

  app.get("/v1/bookings/daily-plans", async (req, reply) => {
    const auth = authGuard(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const rows = await queryParams<{ line_id: string; booking_id: string; daily_plans: unknown }>(
      `SELECT bl.id::text AS line_id, bl.booking_id::text AS booking_id, bl.daily_plans
       FROM v2.booking_lines bl
       JOIN v2.bookings b ON b.id = bl.booking_id AND b.property_id = bl.property_id
       WHERE bl.property_id = $1::uuid
         AND bl.daily_plans IS NOT NULL
         AND jsonb_typeof(bl.daily_plans) = 'array'
         AND b.status NOT IN ('cancelled', 'no_show', 'expired', 'checked_out')`,
      [auth.session.propertyId],
    );
    const lines = rows.flatMap((r) => {
      const parsed = dailyPlansBody.shape.dailyPlans.safeParse(r.daily_plans);
      if (!parsed.success) {
        req.log.warn({ lineId: r.line_id }, "booking_lines.daily_plans malformed; skipped");
        return [];
      }
      return [{ lineId: r.line_id, bookingId: r.booking_id, dailyPlans: parsed.data }];
    });
    return reply.send({ ok: true, lines });
  });

  app.put("/v1/bookings/:bookingId/lines/:lineId/daily-plans", async (req, reply) => {
    const auth = authGuard(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const { bookingId, lineId } = req.params as { bookingId: string; lineId: string };
    const parsed = dailyPlansBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "Invalid dailyPlans payload", issues: parsed.error.issues });
    }
    const firstPlan = parsed.data.dailyPlans[0]!.mealPlan;
    const rows = await queryParams<{ id: string }>(
      `UPDATE v2.booking_lines
       SET daily_plans = $4::jsonb,
           meal_plan = $5
       WHERE id = $1::uuid
         AND booking_id = $2::uuid
         AND property_id = $3::uuid
       RETURNING id::text AS id`,
      [lineId, bookingId, auth.session.propertyId, JSON.stringify(parsed.data.dailyPlans), firstPlan],
    );
    if (rows.length === 0) {
      return reply.code(404).send({ ok: false, error: "Booking line not found" });
    }
    /* Night audit reads the schedule from memory — keep it in step with Postgres. */
    const memLine = store.bookings
      .find((b) => b.id === bookingId && b.propertyId === auth.session.propertyId)
      ?.lines.find((l) => l.id === lineId);
    if (memLine) {
      memLine.dailyPlans = parsed.data.dailyPlans;
      memLine.mealPlan = firstPlan;
    }
    return reply.send({ ok: true, lineId, daysSaved: parsed.data.dailyPlans.length });
  });
}
