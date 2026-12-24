/**
 * Server-backed rate cards: card header + per room-type/season/meal-plan nets,
 * per-card meal component costs (breakfast / lunch / dinner), and agent links
 * (an agent may hold several open cards). Every mutation runs in one transaction with an
 * idempotency ledger (`v2.rate_card_events`).
 */
import type { FastifyInstance } from "fastify";
import { permission } from "@hos-v2/domain";
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
  type CommandContext,
  type CommandResult,
} from "../platform/command.js";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { registerCommand } from "./registry.js";

export const RATE_CARD_KINDS = ["public", "personal", "agent", "mou", "custom"] as const;
const SEASONS = ["peak", "lean"] as const;
const MEAL_PLANS = ["EP", "CP", "MAP", "AP"] as const;

export type MealCosts = {
  breakfastAdult: number | null;
  breakfastChild: number | null;
  lunchAdult: number | null;
  lunchChild: number | null;
  dinnerAdult: number | null;
  dinnerChild: number | null;
};

export type RateCardDto = {
  id: string;
  code: string;
  name: string;
  kind: (typeof RATE_CARD_KINDS)[number];
  active: boolean;
  mealCosts: MealCosts;
};

export type RateCellDto = {
  rateCardId: string;
  roomTypeId: string;
  typeCode: string;
  season: (typeof SEASONS)[number];
  mealPlan: (typeof MEAL_PLANS)[number];
  doubleNet: number;
  singleNet: number;
  extraNet: number;
  childNet: number;
};

export type AgentLinkDto = { agentId: string; rateCardId: string; validFrom: string };

export type RateCardSnapshot = {
  cards: RateCardDto[];
  cells: RateCellDto[];
  links: AgentLinkDto[];
  /** Property-level per-guest fallback when a card has no meal costs. */
  propertyMealRates: { cp: number; map: number; ap: number; extraBed: number };
};

class RateCardError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

const money = z.number().min(0).max(10_000_000);
const nullableMoney = money.nullable();

const mealCostsSchema = z.object({
  breakfastAdult: nullableMoney,
  breakfastChild: nullableMoney,
  lunchAdult: nullableMoney,
  lunchChild: nullableMoney,
  dinnerAdult: nullableMoney,
  dinnerChild: nullableMoney,
});

const MEAL_COLUMNS: Record<keyof MealCosts, string> = {
  breakfastAdult: "breakfast_adult",
  breakfastChild: "breakfast_child",
  lunchAdult: "lunch_adult",
  lunchChild: "lunch_child",
  dinnerAdult: "dinner_adult",
  dinnerChild: "dinner_child",
};

function num(v: string | number | null | undefined): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

type CardRow = {
  id: string;
  code: string;
  name: string;
  kind: RateCardDto["kind"];
  active: boolean;
  breakfast_adult: string | null;
  breakfast_child: string | null;
  lunch_adult: string | null;
  lunch_child: string | null;
  dinner_adult: string | null;
  dinner_child: string | null;
};

function cardFromRow(r: CardRow): RateCardDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    active: r.active,
    mealCosts: {
      breakfastAdult: num(r.breakfast_adult),
      breakfastChild: num(r.breakfast_child),
      lunchAdult: num(r.lunch_adult),
      lunchChild: num(r.lunch_child),
      dinnerAdult: num(r.dinner_adult),
      dinnerChild: num(r.dinner_child),
    },
  };
}

const CARD_SELECT = `SELECT id::text, code, name, kind, active,
  breakfast_adult::text, breakfast_child::text, lunch_adult::text, lunch_child::text,
  dinner_adult::text, dinner_child::text
  FROM v2.rate_cards`;

export async function loadRateCardSnapshot(
  run: TxQueryFn,
  propertyId: string,
): Promise<RateCardSnapshot> {
  const [cards, cells, links, props] = await Promise.all([
    run<CardRow>(`${CARD_SELECT} WHERE property_id = $1::uuid ORDER BY kind = 'public' DESC, code`, [
      propertyId,
    ]),
    run<{
      rate_card_id: string;
      room_type_id: string;
      code: string;
      season: RateCellDto["season"];
      meal_plan: RateCellDto["mealPlan"];
      double_net: string;
      single_net: string;
      extra_net: string;
      child_net: string;
    }>(
      `SELECT c.rate_card_id::text, c.room_type_id::text, t.code, c.season, c.meal_plan,
              c.double_net::text, c.single_net::text, c.extra_net::text, c.child_net::text
         FROM v2.rate_card_cells c
         JOIN v2.room_types t ON t.id = c.room_type_id AND t.property_id = c.property_id
        WHERE c.property_id = $1::uuid`,
      [propertyId],
    ),
    run<{ agent_id: string; rate_card_id: string; valid_from: string }>(
      `SELECT agent_id::text, rate_card_id::text, valid_from::text
         FROM v2.agent_rate_card_links
        WHERE property_id = $1::uuid AND valid_to IS NULL
        ORDER BY valid_from, created_at`,
      [propertyId],
    ),
    run<{ cp: string; map: string; ap: string; extra: string }>(
      `SELECT cp_rate_per_pax::text AS cp, map_rate_per_pax::text AS map,
              ap_rate_per_pax::text AS ap, extra_bed_rate::text AS extra
         FROM v2.properties WHERE id = $1::uuid`,
      [propertyId],
    ),
  ]);
  const p = props[0];
  return {
    cards: cards.map(cardFromRow),
    cells: cells.map((c) => ({
      rateCardId: c.rate_card_id,
      roomTypeId: c.room_type_id,
      typeCode: c.code,
      season: c.season,
      mealPlan: c.meal_plan,
      doubleNet: Number(c.double_net),
      singleNet: Number(c.single_net),
      extraNet: Number(c.extra_net),
      childNet: Number(c.child_net),
    })),
    links: links.map((l) => ({ agentId: l.agent_id, rateCardId: l.rate_card_id, validFrom: l.valid_from })),
    propertyMealRates: {
      cp: Number(p?.cp ?? 0),
      map: Number(p?.map ?? 0),
      ap: Number(p?.ap ?? 0),
      extraBed: Number(p?.extra ?? 0),
    },
  };
}

/** Insert a card and (optionally) clone cells + meal costs from another card in the same property. */
export async function insertRateCard(
  tx: TxQueryFn,
  input: {
    propertyId: string;
    code: string;
    name: string;
    kind: RateCardDto["kind"];
    cloneFromId?: string | null;
  },
): Promise<string> {
  const dup = await tx<{ id: string }>(
    `SELECT id::text FROM v2.rate_cards WHERE property_id = $1::uuid AND upper(code) = upper($2)`,
    [input.propertyId, input.code],
  );
  if (dup[0]) throw new RateCardError(`Code ${input.code} already exists`, "CONFLICT");
  const rows = await tx<{ id: string }>(
    `INSERT INTO v2.rate_cards (property_id, code, name, kind)
     VALUES ($1::uuid, $2, $3, $4) RETURNING id::text`,
    [input.propertyId, input.code, input.name, input.kind],
  );
  const id = rows[0]!.id;
  if (input.cloneFromId) {
    const src = await tx<{ id: string }>(
      `SELECT id::text FROM v2.rate_cards WHERE id = $1::uuid AND property_id = $2::uuid`,
      [input.cloneFromId, input.propertyId],
    );
    if (!src[0]) throw new RateCardError("Source card not found for this property", "NOT_FOUND");
    await tx(
      `UPDATE v2.rate_cards d
          SET breakfast_adult = s.breakfast_adult, breakfast_child = s.breakfast_child,
              lunch_adult = s.lunch_adult, lunch_child = s.lunch_child,
              dinner_adult = s.dinner_adult, dinner_child = s.dinner_child
         FROM v2.rate_cards s
        WHERE d.id = $1::uuid AND s.id = $2::uuid`,
      [id, input.cloneFromId],
    );
    await tx(
      `INSERT INTO v2.rate_card_cells
         (property_id, rate_card_id, room_type_id, season, meal_plan, double_net, single_net, extra_net, child_net)
       SELECT property_id, $1::uuid, room_type_id, season, meal_plan, double_net, single_net, extra_net, child_net
         FROM v2.rate_card_cells
        WHERE rate_card_id = $2::uuid AND property_id = $3::uuid`,
      [id, input.cloneFromId, input.propertyId],
    );
  }
  return id;
}

/**
 * Add a card to the agent, unlink one card, or clear every open link.
 * Adding a card leaves the agent's other open cards in place.
 */
export async function linkAgentToCard(
  tx: TxQueryFn,
  input: {
    propertyId: string;
    agentId: string;
    rateCardId: string | null;
    actor: string;
    /** Close only `rateCardId` for this agent. Requires a card id. */
    unlink?: boolean;
    /** Ignored. Kept so older clients that still send replace do not fail validation. */
    replace?: boolean;
  },
): Promise<void> {
  const agent = await tx<{ id: string }>(
    `SELECT id::text FROM v2.agents WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
    [input.agentId, input.propertyId],
  );
  if (!agent[0]) throw new RateCardError("Agent not found for this property", "NOT_FOUND");

  const open = await tx<{ rate_card_id: string; code: string }>(
    `SELECT l.rate_card_id::text, c.code
       FROM v2.agent_rate_card_links l
       JOIN v2.rate_cards c ON c.id = l.rate_card_id AND c.property_id = l.property_id
      WHERE l.property_id = $1::uuid AND l.agent_id = $2::uuid AND l.valid_to IS NULL
      FOR UPDATE OF l`,
    [input.propertyId, input.agentId],
  );

  if (input.unlink) {
    if (!input.rateCardId) {
      throw new RateCardError("Pick the rate card to unlink", "VALIDATION");
    }
    await tx(
      `UPDATE v2.agent_rate_card_links
          SET valid_to = GREATEST(valid_from, CURRENT_DATE - 1)
        WHERE property_id = $1::uuid AND agent_id = $2::uuid
          AND rate_card_id = $3::uuid AND valid_to IS NULL`,
      [input.propertyId, input.agentId, input.rateCardId],
    );
    return;
  }

  if (!input.rateCardId) {
    await tx(
      `UPDATE v2.agent_rate_card_links
          SET valid_to = GREATEST(valid_from, CURRENT_DATE - 1)
        WHERE property_id = $1::uuid AND agent_id = $2::uuid AND valid_to IS NULL`,
      [input.propertyId, input.agentId],
    );
    return;
  }

  if (open.some((row) => row.rate_card_id === input.rateCardId)) return;

  const card = await tx<{ active: boolean; kind: string; code: string }>(
    `SELECT active, kind, code FROM v2.rate_cards WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
    [input.rateCardId, input.propertyId],
  );
  if (!card[0]) throw new RateCardError("Rate card not found for this property", "NOT_FOUND");
  if (!card[0].active) throw new RateCardError("Rate card is archived", "STATE");
  if (card[0].kind === "mou") {
    const taken = await tx<{ name: string }>(
      `SELECT a.name
         FROM v2.agent_rate_card_links l
         JOIN v2.agents a ON a.id = l.agent_id AND a.property_id = l.property_id
        WHERE l.property_id = $1::uuid AND l.rate_card_id = $2::uuid
          AND l.valid_to IS NULL AND l.agent_id <> $3::uuid
        LIMIT 1`,
      [input.propertyId, input.rateCardId, input.agentId],
    );
    if (taken[0]) {
      throw new RateCardError(
        `MoU card ${card[0].code} already has ${taken[0].name}. One agent per MoU card.`,
        "STATE",
      );
    }
  }

  await tx(
    `INSERT INTO v2.agent_rate_card_links (property_id, agent_id, rate_card_id, created_by)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4)`,
    [input.propertyId, input.agentId, input.rateCardId, input.actor],
  );
}

async function runIdempotent(
  propertyId: string,
  idempotencyKey: string,
  command: string,
  actor: string,
  fn: (tx: TxQueryFn) => Promise<void>,
): Promise<RateCardSnapshot> {
  return withSqlTransaction(async (tx) => {
    const replay = await tx<{ result: RateCardSnapshot }>(
      `SELECT result FROM v2.rate_card_events WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
      [propertyId, idempotencyKey],
    );
    if (replay[0]) return replay[0].result;
    /* Serialize card edits per property so concurrent saves cannot interleave. */
    await tx(`SELECT id FROM v2.properties WHERE id = $1::uuid FOR UPDATE`, [propertyId]);
    await fn(tx);
    const snap = await loadRateCardSnapshot(tx, propertyId);
    await tx(
      `INSERT INTO v2.rate_card_events (property_id, idempotency_key, command, result, actor)
       VALUES ($1::uuid, $2::uuid, $3, $4::jsonb, $5)`,
      [propertyId, idempotencyKey, command, JSON.stringify(snap), actor],
    );
    return snap;
  });
}

async function execute(
  command: string,
  ctx: CommandContext,
  propertyId: string,
  idempotencyKey: string,
  fn: (tx: TxQueryFn) => Promise<void>,
): Promise<CommandResult<RateCardSnapshot>> {
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    const snap = await runIdempotent(propertyId, idempotencyKey, command, ctx.actor.staffId, fn);
    ctx.audit({ action: command, entityType: "rate_card", after: { cards: snap.cards.length } });
    ctx.emit({
      type: "rates.cards_changed",
      aggregateType: "property",
      aggregateId: propertyId,
      payload: { command },
    });
    return { ok: true, data: snap };
  } catch (err) {
    if (err instanceof RateCardError) return { ok: false, error: err.message, code: err.code };
    const msg = err instanceof Error ? err.message : String(err);
    if (/duplicate key|unique constraint/i.test(msg)) {
      const replay = await queryParams<{ result: RateCardSnapshot }>(
        `SELECT result FROM v2.rate_card_events WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [propertyId, idempotencyKey],
      );
      if (replay[0]) return { ok: true, data: replay[0].result };
      return { ok: false, error: "Duplicate rate card code or open agent link", code: "CONFLICT" };
    }
    console.error(`[rate-cards] ${command} failed`, { propertyId, err: msg });
    return { ok: false, error: "RATE_CARD_PERSIST_FAILED", code: "PERSIST" };
  }
}

function slugifyCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
}

registerCommand("rates.cardCreate", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      code: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(120),
      kind: z.enum(RATE_CARD_KINDS),
      cloneFromId: z.string().uuid().optional().nullable(),
      agentId: z.string().uuid().optional().nullable(),
      replace: z.boolean().optional(),
      unlink: z.boolean().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const code = slugifyCode(input.code);
  if (!code) return { ok: false, error: "Code is required", code: "VALIDATION" };
  return execute("rates.cardCreate", ctx, input.propertyId, input.idempotencyKey, async (tx) => {
    const id = await insertRateCard(tx, {
      propertyId: input.propertyId,
      code,
      name: input.name,
      kind: input.kind,
      cloneFromId: input.cloneFromId ?? null,
    });
    if (input.agentId) {
      await linkAgentToCard(tx, {
        propertyId: input.propertyId,
        agentId: input.agentId,
        rateCardId: id,
        actor: ctx.actor.staffId,
      });
    }
  });
});

registerCommand("rates.cardUpdate", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      rateCardId: z.string().uuid(),
      name: z.string().trim().min(1).max(120).optional(),
      active: z.boolean().optional(),
      mealCosts: mealCostsSchema.partial().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return execute("rates.cardUpdate", ctx, input.propertyId, input.idempotencyKey, async (tx) => {
    const rows = await tx<{ kind: string; active: boolean }>(
      `SELECT kind, active FROM v2.rate_cards WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
      [input.rateCardId, input.propertyId],
    );
    const card = rows[0];
    if (!card) throw new RateCardError("Rate card not found", "NOT_FOUND");
    if (input.active === false) {
      if (card.kind === "public") throw new RateCardError("Public rate card cannot be archived", "STATE");
      const others = await tx<{ n: number }>(
        `SELECT count(*)::int AS n FROM v2.rate_cards
          WHERE property_id = $1::uuid AND active AND id <> $2::uuid`,
        [input.propertyId, input.rateCardId],
      );
      if ((others[0]?.n ?? 0) < 1) throw new RateCardError("Keep at least one active rate card", "STATE");
      /* Agents on an archived card fall back to the default card resolution. */
      await tx(
        `UPDATE v2.agent_rate_card_links
            SET valid_to = GREATEST(valid_from, CURRENT_DATE - 1)
          WHERE property_id = $1::uuid AND rate_card_id = $2::uuid AND valid_to IS NULL`,
        [input.propertyId, input.rateCardId],
      );
    }
    const sets: string[] = [];
    const params: unknown[] = [input.rateCardId, input.propertyId];
    if (input.name !== undefined) {
      params.push(input.name);
      sets.push(`name = $${params.length}`);
    }
    if (input.active !== undefined) {
      params.push(input.active);
      sets.push(`active = $${params.length}`);
    }
    for (const [key, col] of Object.entries(MEAL_COLUMNS) as [keyof MealCosts, string][]) {
      const v = input.mealCosts?.[key];
      if (v === undefined) continue;
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    }
    if (sets.length === 0) return;
    await tx(
      `UPDATE v2.rate_cards SET ${sets.join(", ")}, version = version + 1, updated_at = now()
        WHERE id = $1::uuid AND property_id = $2::uuid`,
      params,
    );
  });
});

registerCommand("rates.cardSetCells", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      rateCardId: z.string().uuid(),
      cells: z
        .array(
          z.object({
            roomTypeId: z.string().uuid(),
            season: z.enum(SEASONS),
            mealPlan: z.enum(MEAL_PLANS).default("EP"),
            doubleNet: money,
            singleNet: money,
            extraNet: money,
            childNet: money,
          }),
        )
        .min(1)
        .max(400),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return execute("rates.cardSetCells", ctx, input.propertyId, input.idempotencyKey, async (tx) => {
    const card = await tx<{ id: string }>(
      `SELECT id::text FROM v2.rate_cards WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
      [input.rateCardId, input.propertyId],
    );
    if (!card[0]) throw new RateCardError("Rate card not found", "NOT_FOUND");
    const typeIds = [...new Set(input.cells.map((c) => c.roomTypeId))];
    const owned = await tx<{ id: string }>(
      `SELECT id::text FROM v2.room_types WHERE property_id = $1::uuid AND id = ANY($2::uuid[])`,
      [input.propertyId, typeIds],
    );
    if (owned.length !== typeIds.length) {
      throw new RateCardError("Room type not found for this property", "NOT_FOUND");
    }
    for (const c of input.cells) {
      await tx(
        `INSERT INTO v2.rate_card_cells
           (property_id, rate_card_id, room_type_id, season, meal_plan, double_net, single_net, extra_net, child_net)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (rate_card_id, room_type_id, season, meal_plan) DO UPDATE SET
           double_net = EXCLUDED.double_net, single_net = EXCLUDED.single_net,
           extra_net = EXCLUDED.extra_net, child_net = EXCLUDED.child_net, updated_at = now()`,
        [
          input.propertyId,
          input.rateCardId,
          c.roomTypeId,
          c.season,
          c.mealPlan,
          c.doubleNet,
          c.singleNet,
          c.extraNet,
          c.childNet,
        ],
      );
    }
  });
});

/** Drop a custom CP/MAP/AP row so that plan goes back to EP room + card meal costs. EP rows are never cleared. */
registerCommand("rates.cardClearPlanCell", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      rateCardId: z.string().uuid(),
      roomTypeId: z.string().uuid(),
      season: z.enum(SEASONS),
      mealPlan: z.enum(["CP", "MAP", "AP"]),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return execute("rates.cardClearPlanCell", ctx, input.propertyId, input.idempotencyKey, async (tx) => {
    const card = await tx<{ id: string }>(
      `SELECT id::text FROM v2.rate_cards WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
      [input.rateCardId, input.propertyId],
    );
    if (!card[0]) throw new RateCardError("Rate card not found", "NOT_FOUND");
    await tx(
      `DELETE FROM v2.rate_card_cells
        WHERE property_id = $1::uuid AND rate_card_id = $2::uuid AND room_type_id = $3::uuid
          AND season = $4 AND meal_plan = $5 AND meal_plan <> 'EP'`,
      [input.propertyId, input.rateCardId, input.roomTypeId, input.season, input.mealPlan],
    );
  });
});

registerCommand("rates.cardAssignAgent", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      agentId: z.string().uuid(),
      rateCardId: z.string().uuid().nullable(),
      replace: z.boolean().optional(),
      unlink: z.boolean().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return execute("rates.cardAssignAgent", ctx, input.propertyId, input.idempotencyKey, async (tx) => {
    await linkAgentToCard(tx, {
      propertyId: input.propertyId,
      agentId: input.agentId,
      rateCardId: input.rateCardId,
      actor: ctx.actor.staffId,
      unlink: input.unlink === true,
    });
  });
});

export async function registerRateCardRoutes(app: FastifyInstance) {
  app.get("/v1/rate-cards", async (req, reply) => {
    const gate = requireDb();
    if (!gate.ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const token = bearerToken(req.headers.authorization);
    const session = token ? verifyDeskToken(token) : null;
    if (!session) return reply.code(401).send({ ok: false, error: "Sign in required" });
    try {
      const snap = await loadRateCardSnapshot(queryParams, session.propertyId);
      return reply.send({ ok: true, ...snap });
    } catch (err) {
      req.log.error({ err, propertyId: session.propertyId }, "[rate-cards] snapshot failed");
      return reply.code(500).send({ ok: false, error: "RATE_CARD_LOAD_FAILED" });
    }
  });
}
