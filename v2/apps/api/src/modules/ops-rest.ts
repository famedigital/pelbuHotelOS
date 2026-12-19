/**
 * Thin REST aliases for the 6 ops superpowers.
 * Delegates to the same command handlers / parsers as /v1/command — no parallel logic.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { normalizeActorRole } from "@hos-v2/domain";
import { z } from "zod";
import { parseBankStatementText } from "../lib/bank-parsers.js";
import type { Actor, CommandContext } from "../platform/command.js";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { commandHandlers } from "./registry.js";

type MakeCtx = (actor: Actor) => {
  ctx: CommandContext;
  flush: () => void;
};

const ALLOWED_OPS_ROLES = new Set(["staff", "owner", "super_admin"]);

function requireOpsActor(
  req: FastifyRequest,
  reply: FastifyReply,
  propertyId: string,
): Actor | null {
  const claims = verifyDeskToken(bearerToken(req.headers.authorization));
  if (!claims) {
    reply.code(401).send({ ok: false, error: "Authentication required" });
    return null;
  }
  if (claims.role === "hotel_desk") {
    reply.code(403).send({ ok: false, error: "Staff PIN unlock required before ops actions" });
    return null;
  }
  if (!ALLOWED_OPS_ROLES.has(claims.role)) {
    reply.code(403).send({ ok: false, error: "Staff or owner role required" });
    return null;
  }
  if (claims.role !== "super_admin" && claims.propertyId !== propertyId) {
    reply.code(403).send({ ok: false, error: "Property does not match active session" });
    return null;
  }
  return {
    propertyId: claims.role === "super_admin" ? propertyId : claims.propertyId,
    tenantId: claims.organizationId ?? claims.propertyId,
    staffId: claims.staffId ?? claims.sub,
    role: normalizeActorRole(claims.deskRole || claims.role),
  };
}

async function runNamed(
  command: string,
  input: unknown,
  actor: Actor,
  makeCtx: MakeCtx,
) {
  const fn = commandHandlers.get(command);
  if (!fn) return { ok: false as const, error: `Unknown command ${command}` };
  const { ctx, flush } = makeCtx(actor);
  const result = await fn(input, ctx);
  if (result.ok) flush();
  return result;
}

export function registerOpsRestRoutes(
  app: FastifyInstance,
  makeCtx: MakeCtx,
): void {
  /** SP1 — CFM cash advance: debit till + open procurement_advances */
  app.post<{
    Body: {
      propertyId: string;
      amountBtn: number;
      tillBalanceBtn: number;
      purpose?: string;
      idempotencyKey: string;
    };
  }>("/v1/fiscal/till/advance", async (req, reply) => {
    const body = z
      .object({
        propertyId: z.string().uuid(),
        amountBtn: z.number().positive(),
        tillBalanceBtn: z.number().nonnegative(),
        purpose: z.string().default("cfm_market"),
        idempotencyKey: z.string().uuid(),
      })
      .parse(req.body);
    const actor = requireOpsActor(req, reply, body.propertyId);
    if (!actor) return;
    const result = await runNamed(
      "procurement.issueAdvance",
      {
        propertyId: body.propertyId,
        amountBtn: body.amountBtn,
        tillBalanceBtn: body.tillBalanceBtn,
        purpose: body.purpose,
        idempotencyKey: body.idempotencyKey,
      },
      actor,
      makeCtx,
    );
    if (!result.ok) {
      const status = result.error === "DATABASE_REQUIRED" ? 503 : 400;
      return reply.code(status).send(result);
    }
    return result;
  });

  /** SP1 — reconcile advance: receipts vs float, return change to till */
  app.post<{
    Body: {
      propertyId: string;
      advanceId: string;
      spentBtn: number;
      changeReturnedBtn: number;
      idempotencyKey: string;
    };
  }>("/v1/fiscal/till/reconcile-advance", async (req, reply) => {
    const body = z
      .object({
        propertyId: z.string().uuid(),
        advanceId: z.string().uuid(),
        spentBtn: z.number().nonnegative(),
        changeReturnedBtn: z.number().nonnegative(),
        idempotencyKey: z.string().uuid(),
      })
      .parse(req.body);
    const actor = requireOpsActor(req, reply, body.propertyId);
    if (!actor) return;
    const result = await runNamed(
      "procurement.reconcileAdvance",
      {
        propertyId: body.propertyId,
        advanceId: body.advanceId,
        spentBtn: body.spentBtn,
        changeReturnedBtn: body.changeReturnedBtn,
        idempotencyKey: body.idempotencyKey,
      },
      actor,
      makeCtx,
    );
    if (!result.ok) {
      const status = result.error === "DATABASE_REQUIRED" ? 503 : 400;
      return reply.code(status).send(result);
    }
    return result;
  });

  /** SP3 — SC tip pool run (immutable period lock via unique period_ym) */
  app.post<{
    Body: {
      propertyId: string;
      periodYm: string;
      poolBtn: number;
      staff: Array<{ staffId: string; tipPoints: number; daysWorked: number }>;
      idempotencyKey: string;
    };
  }>("/v1/hr/tip-pool/run", async (req, reply) => {
    const body = z
      .object({
        propertyId: z.string().uuid(),
        periodYm: z.string().regex(/^\d{4}-\d{2}$/),
        poolBtn: z.number().nonnegative(),
        staff: z.array(
          z.object({
            staffId: z.string().uuid(),
            tipPoints: z.number().positive(),
            daysWorked: z.number().nonnegative(),
          }),
        ),
        idempotencyKey: z.string().uuid(),
      })
      .parse(req.body);
    const actor = requireOpsActor(req, reply, body.propertyId);
    if (!actor) return;
    const result = await runNamed(
      "hr.runScTipPool",
      {
        propertyId: body.propertyId,
        periodYm: body.periodYm,
        poolBtn: body.poolBtn,
        staff: body.staff,
        idempotencyKey: body.idempotencyKey,
      },
      actor,
      makeCtx,
    );
    if (!result.ok) {
      const status = result.error === "DATABASE_REQUIRED" ? 503 : 400;
      return reply.code(status).send(result);
    }
    return result;
  });

  /**
   * SP6 — bank CSV/text upload: parse BoB/BNB/DrukPNB then import lines.
   * Multipart is accepted as raw text body (desk reads File → text).
   */
  app.post<{
    Body: {
      propertyId: string;
      bankCode: "bob" | "bnb" | "drukpnb";
      text: string;
      accountLabel?: string;
      statementDate?: string;
      sourceFilename?: string;
      idempotencyKey: string;
    };
  }>("/v1/finance/bank-recon/upload", async (req, reply) => {
    const body = z
      .object({
        propertyId: z.string().uuid(),
        bankCode: z.enum(["bob", "bnb", "drukpnb"]),
        text: z.string().min(1).max(500_000),
        accountLabel: z.string().optional(),
        statementDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        sourceFilename: z.string().optional(),
        idempotencyKey: z.string().uuid(),
      })
      .parse(req.body);
    const actor = requireOpsActor(req, reply, body.propertyId);
    if (!actor) return;

    const parsed = parseBankStatementText(body.bankCode, body.text);
    if (parsed.lines.length === 0) {
      return reply.code(400).send({
        ok: false,
        error: "NO_PARSEABLE_LINES",
        data: { warnings: parsed.warnings },
      });
    }

    const statementDate =
      body.statementDate ??
      parsed.lines[0]?.txnDate ??
      new Date().toISOString().slice(0, 10);

    const result = await runNamed(
      "finance.importBankStatement",
      {
        propertyId: body.propertyId,
        bankCode: body.bankCode,
        accountLabel: body.accountLabel ?? `${body.bankCode.toUpperCase()} import`,
        statementDate,
        sourceFilename: body.sourceFilename,
        lines: parsed.lines.map((l) => ({
          txnDate: l.txnDate,
          description: l.description,
          amountBtn: l.amountBtn,
          direction: l.direction,
          externalRef: l.externalRef,
        })),
        idempotencyKey: body.idempotencyKey,
      },
      actor,
      makeCtx,
    );
    if (!result.ok) {
      const status = result.error === "DATABASE_REQUIRED" ? 503 : 400;
      return reply.code(status).send({
        ok: false,
        error: result.error,
        data: {
          warnings: parsed.warnings,
          parsedCount: parsed.lines.length,
        },
      });
    }
    const imported =
      result.data && typeof result.data === "object"
        ? (result.data as Record<string, unknown>)
        : {};
    return {
      ok: true,
      data: {
        ...imported,
        warnings: parsed.warnings,
        parsedCount: parsed.lines.length,
      },
    };
  });
}
