import { loadApiEnvFile } from "./platform/load-env.js";
loadApiEnvFile();

import Fastify from "fastify";
import cors from "@fastify/cors";
import { z } from "zod";
import { globalOutbox, type Actor, type OutboxEvent } from "./platform/command.js";
import { store } from "./platform/memory-store.js";
import { syncPropertyFromDb } from "./platform/property-sync.js";
import { MODULE_REGISTRY, commandHandlers } from "./modules/registry.js";
import { runCoreHandlers } from "./modules/handlers.js";

import "./modules/wave-a.js";
import "./modules/wave-b.js";
import "./modules/wave-c.js";
import "./modules/stay-rebill.js";
import "./modules/wave-d.js";
import "./modules/wave-menu.js";
import "./modules/wave-dining.js";
import {
  diningGuestOpen,
} from "./modules/wave-dining.js";
import { hospGuestOrder, hospGuestServiceCall } from "./modules/wave-hosp-counter.js";
import "./modules/wave-e.js";
import "./modules/wave-f.js";
import "./modules/wave-g.js";
import "./modules/wave-h.js";
import "./modules/wave-i.js";
import "./modules/procurement-bills.js";
import "./modules/wave-pos-ops.js";
import "./modules/bar-stock.js";
import "./modules/wave-pos-checks.js";
import "./modules/group-billing.js";
import { registerRateCardRoutes } from "./modules/rate-cards.js";
import { registerPartyLedgerRoutes } from "./modules/party-ledger.js";
import "./modules/wave-hr-ops.js";
import "./modules/wave-reports.js";
import "./modules/hermes/wave-hermes.js";
import "./modules/guest-docs.js";
import "./modules/guest-prereg.js";
import { guestPreregOpen, guestPreregSubmit } from "./modules/guest-prereg.js";
import {
  handleTelegramUpdate,
  type TelegramUpdate,
} from "./modules/hermes/handle-update.js";
import { telegramWebhookSecret } from "./modules/hermes/bot-api.js";
import {
  admsHandshakeBody,
  lateMinutesForPunch,
  normalizeActorRole,
  parseAttlogBody,
  pickShiftForPunch,
  quoteNight,
  cleanAgentDisplayName,
  isOwnerDeskRole,
} from "@hos-v2/domain";
import {
  closeDb,
  getDatabaseUrl,
  getDb,
  getOpenTillBalance,
  initDbFromEnv,
  insertAttendancePunches,
  listAttendancePunches,
  loadFrontOfficeSnapshot,
  loadHermesSnapshot,
  queryParams,
  queryRaw,
  requireDb,
  resolveDefaultPropertyId,
} from "@hos-v2/db";
import { assertNoPublicBookingsAccess } from "./platform/public-guard.js";
import { hydratePosMenuFromPublicDb } from "./platform/pos-menu-hydrate.js";
import { getProcurementAdvances } from "./modules/wave-i.js";
import { registerOpsRestRoutes } from "./modules/ops-rest.js";
import { registerAuthPinRoutes } from "./modules/auth-pin.js";
import { registerAuthPortalRoutes } from "./modules/auth-portals.js";
import { registerAuthHotelEmailRoutes } from "./modules/auth-hotel-email.js";
import { registerOnboardingCommissionRoutes } from "./modules/onboarding-commission.js";
import { registerHotelOpsSuiteRoutes } from "./modules/hotel-ops-suite.js";
import { registerOwnerDashboardRoutes } from "./modules/owner-dashboard.js";
import { registerReportsRoutes } from "./modules/reports/routes.js";
import { registerMealPlanRatesRoutes } from "./modules/meal-plan-rates.js";
import { registerAuthPortalEmailRoutes } from "./modules/auth-portal-email.js";
import { registerAuthE2eDemoRoutes } from "./modules/auth-e2e-demo.js";
import { registerAuthUnifiedLoginRoutes } from "./modules/auth-unified-login.js";
import { registerGstRoutes } from "./modules/gst.js";
import { registerFinanceBooksRoutes } from "./modules/finance-books.js";
import { registerGeoSearchRoutes } from "./modules/geo-search.js";
import { registerProcurementBillRoutes } from "./modules/procurement-bills.js";
import { registerSuperadminRoutes } from "./modules/superadmin.js";
import { registerPartnerRegistryRoutes } from "./modules/partner-registry.js";
import { registerRoomPhotoRoutes } from "./modules/room-photos.js";
import { registerRateShareRoutes } from "./modules/rate-share.js";
import { ensureLogisticsLoaded, logisticsFor } from "./modules/stay-logistics.js";
import "./modules/stay-fnb.js";
import {
  assertDeskJwtSecretConfigured,
  bearerToken,
  verifyDeskToken,
  type DeskTokenClaims,
} from "./platform/desk-token.js";
import "./modules/agency-org.js";
import "./modules/agency-guides.js";
import "./modules/agency-fleet.js";
import "./modules/agency-trips.js";
import "./modules/agency-trip-graph.js";
import "./modules/agency-catalog.js";

assertDeskJwtSecretConfigured();

type AuditBufferEntry = {
  action: string;
  entityType: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  at: string;
  actor: Actor;
};
const auditBuffer: AuditBufferEntry[] = [];
const AUDIT_BUFFER_MAX = 2_000;

function makeCtx(actor: Actor) {
  const pending: OutboxEvent[] = [];
  return {
    ctx: {
      actor,
      emit: (event: OutboxEvent) => {
        pending.push(event);
      },
      audit: (entry: {
        action: string;
        entityType: string;
        entityId?: string;
        before?: unknown;
        after?: unknown;
        reason?: string;
      }) => {
        auditBuffer.push({ ...entry, at: new Date().toISOString(), actor });
        if (auditBuffer.length > AUDIT_BUFFER_MAX) {
          auditBuffer.splice(0, auditBuffer.length - AUDIT_BUFFER_MAX);
        }
        const db = getDb();
        if (db && /^[0-9a-f-]{36}$/i.test(actor.propertyId)) {
          const staffUuid = /^[0-9a-f-]{36}$/i.test(actor.staffId) ? actor.staffId : null;
          const entityUuid =
            entry.entityId && /^[0-9a-f-]{36}$/i.test(String(entry.entityId))
              ? String(entry.entityId)
              : null;
          void queryParams(
            `INSERT INTO v2.audit_log (property_id, actor_staff_id, actor_role, action, entity_type, entity_id, before, after, reason)
             VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::uuid, $7::jsonb, $8::jsonb, $9)`,
            [
              actor.propertyId,
              staffUuid,
              actor.role,
              entry.action,
              entry.entityType,
              entityUuid,
              entry.before === undefined ? null : JSON.stringify(entry.before),
              entry.after === undefined ? null : JSON.stringify(entry.after),
              entry.reason ?? null,
            ],
          ).catch((err) => {
            app.log.warn({ err, action: entry.action }, "audit_log persist failed");
          });
        }
      },
    },
    flush() {
      const db = getDb();
      const validProp = /^[0-9a-f-]{36}$/i.test(actor.propertyId);
      for (const event of pending) {
        globalOutbox.push(actor.propertyId, event);
        if (db && validProp && /^[0-9a-f-]{36}$/i.test(String(event.aggregateId ?? ""))) {
          void queryParams(
            `INSERT INTO v2.events (property_id, type, aggregate_type, aggregate_id, payload)
             VALUES ($1::uuid, $2, $3, $4::uuid, $5::jsonb)`,
            [
              actor.propertyId,
              event.type,
              event.aggregateType,
              event.aggregateId,
              JSON.stringify(event.payload ?? {}),
            ],
          ).catch((err) => {
            app.log.warn({ err, type: event.type }, "events outbox persist failed");
          });
        }
      }
      pending.length = 0;
    },
  };
}

const app = Fastify({ logger: true, trustProxy: true });

app.setErrorHandler((err, req, reply) => {
  if (err instanceof z.ZodError) {
    return reply.code(400).send({
      ok: false,
      error: "VALIDATION_ERROR",
      message: err.issues[0]?.message ?? "Invalid request payload",
    });
  }
  const status = (err as { statusCode?: number }).statusCode ?? 500;
  req.log.error({ err, url: req.url, method: req.method }, "unhandled route error");
  const isProd = String(process.env.NODE_ENV ?? "").toLowerCase() === "production";
  return reply.code(status).send({
    ok: false,
    error: status >= 500 && isProd ? "Internal server error" : (err instanceof Error ? err.message : "Request failed"),
  });
});

const EXTRA_CORS_ORIGINS = new Set(
  String(process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

const ALLOWED_SSLIP_HOSTS = new Set(
  [
    "desk-v2.165.22.211.20.sslip.io",
    "zkggxjoxur9j8hxcghclplhw.165.22.211.20.sslip.io",
    ...String(process.env.CORS_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  ],
);

function isAllowedOrigin(origin: string): boolean {
  if (EXTRA_CORS_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    const h = url.hostname;
    if (
      h === "localhost" ||
      h === "127.0.0.1" ||
      h === "innorahotel.com" ||
      h.endsWith(".innorahotel.com") ||
      ALLOWED_SSLIP_HOSTS.has(h)
    ) {
      return true;
    }
  } catch {
    /* invalid origin */
  }
  return false;
}

await app.register(cors, {
  origin(origin, cb) {
    if (!origin) return cb(null, true);
    if (isAllowedOrigin(origin)) return cb(null, true);
    return cb(new Error("CORS origin not allowed"), false);
  },
});

app.addHook("onSend", async (_req, reply) => {
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("X-Frame-Options", "DENY");
  reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
  reply.header("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
});

const authRateBuckets = new Map<string, { count: number; resetAt: number }>();
const AUTH_RATE_WINDOW_MS = 5 * 60 * 1000;
const AUTH_RATE_MAX = 25;

const RATE_LIMITED_AUTH_PATHS = new Set([
  "/v1/auth/pin",
  "/v1/auth/pin/switch-hotel",
  "/v1/auth/verify-manager-pin",
  "/v1/auth/login",
  "/v1/auth/hotel/unlock",
  "/v1/auth/hotel/login",
  "/v1/auth/portal/login",
  "/v1/auth/portal/email-login",
  "/v1/auth/platform/login",
]);

/** Explicit tiny allowlist of public /v1/* paths (everything else under /v1/ is default-deny). */
const PUBLIC_V1_EXACT = new Set([
  "/v1/auth/login",
  "/v1/auth/hotels",
  "/v1/auth/hotel/login",
  "/v1/auth/hotel/unlock",
  "/v1/auth/portal/login",
  "/v1/auth/portal/email-login",
  "/v1/auth/platform/login",
  "/v1/auth/e2e/hotel-gate",
  "/v1/auth/e2e/staff-pin",
  "/v1/auth/e2e/platform",
  "/v1/auth/e2e/registry-cleanup",
  "/v1/telegram/webhook",
  "/v1/cron/tick",
]);

function isPublicV1Path(path: string, method = "GET"): boolean {
  if (PUBLIC_V1_EXACT.has(path)) return true;
  if (path.startsWith("/v1/rate-share/")) return true;
  if (method === "GET" && /^\/v1\/brand\/logo\/[0-9a-f-]{36}$/i.test(path)) return true;
  if (path.startsWith("/v1/guest/table/")) return true;
  if (path.startsWith("/v1/guest/prereg/")) return true;
  if (path.startsWith("/v1/agency/share/")) return true;
  if (path.startsWith("/v1/room-photos/file/")) return true;
  return false;
}

app.addHook("onRequest", async (req, reply) => {
  if (req.method === "OPTIONS") return;
  const path = req.url.split("?")[0] ?? "";

  if (
    req.method === "POST" &&
    (RATE_LIMITED_AUTH_PATHS.has(path) || /^\/v1\/rate-share\/[A-Za-z0-9]+\/unlock$/.test(path))
  ) {
    const now = Date.now();
    if (authRateBuckets.size > 5_000) {
      for (const [k, v] of authRateBuckets) {
        if (v.resetAt <= now) authRateBuckets.delete(k);
      }
    }
    const key = `${req.ip}:${path}`;
    const cur = authRateBuckets.get(key);
    if (!cur || cur.resetAt <= now) {
      authRateBuckets.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
    } else {
      cur.count += 1;
      if (cur.count > AUTH_RATE_MAX) {
        const retrySec = Math.max(1, Math.ceil((cur.resetAt - now) / 1000));
        reply.header("Retry-After", String(retrySec));
        return reply.code(429).send({
          ok: false,
          error: "Too many authentication attempts. Please wait and retry.",
        });
      }
    }
  }

  /* Default-deny authentication for all /v1/* routes not explicitly allowlisted. */
  if (!path.startsWith("/v1/") || isPublicV1Path(path, req.method)) return;

  const query = (req.query ?? {}) as { propertyId?: string; token?: string };
  const rawToken =
    bearerToken(req.headers.authorization) ??
    (path === "/v1/live/stream" && typeof query.token === "string" ? query.token : null);
  const claims = verifyDeskToken(rawToken);
  if (!claims) {
    return reply.code(401).send({ ok: false, error: "Authentication required" });
  }
  (req as unknown as { deskClaims?: DeskTokenClaims }).deskClaims = claims;

  /* Enforce propertyId scoping whenever supplied in query string. */
  if (
    typeof query.propertyId === "string" &&
    query.propertyId.trim().length > 0 &&
    claims.role !== "super_admin" &&
    !(claims.role === "owner" && (path === "/v1/auth/staff" || path.startsWith("/v1/gst/"))) &&
    !(path.startsWith("/v1/owner/") && claims.role === "staff" && isOwnerDeskRole(claims.deskRole))
  ) {
    if (query.propertyId !== claims.propertyId) {
      return reply.code(403).send({ ok: false, error: "Property does not match active session" });
    }
  }
});
await registerAuthPinRoutes(app);
await registerAuthPortalRoutes(app);
await registerAuthHotelEmailRoutes(app);
await registerOnboardingCommissionRoutes(app);
await registerHotelOpsSuiteRoutes(app);
await registerOwnerDashboardRoutes(app);
await registerReportsRoutes(app);
await registerMealPlanRatesRoutes(app);
await registerRateCardRoutes(app);
await registerPartyLedgerRoutes(app);
await registerAuthPortalEmailRoutes(app);
await registerAuthUnifiedLoginRoutes(app);
await registerGstRoutes(app);
await registerFinanceBooksRoutes(app);
await registerGeoSearchRoutes(app);
await registerProcurementBillRoutes(app);
await registerSuperadminRoutes(app);
await registerPartnerRegistryRoutes(app);
await registerRoomPhotoRoutes(app);
await registerRateShareRoutes(app);
registerAuthE2eDemoRoutes(app);

app.addContentTypeParser(
  "text/plain",
  { parseAs: "string" },
  (_req, body, done) => {
    done(null, body);
  },
);

app.get("/health", async (_req, reply) => {
  const db = getDb();
  let dbOk: boolean | "unbound" = "unbound";
  if (db) {
    try {
      await queryRaw("SELECT 1");
      dbOk = true;
    } catch {
      dbOk = false;
      return reply.code(503).send({
        ok: false,
        app: "hos-v2-api",
        db: false,
      });
    }
  }
  return {
    ok: true,
    app: "hos-v2-api",
    db: dbOk,
    modules: MODULE_REGISTRY.length,
    commands: commandHandlers.size,
  };
});

/** Telegram Hermes webhook — secret via header `x-telegram-bot-api-secret-token` (fail-closed). */
app.post<{ Body: TelegramUpdate }>("/v1/telegram/webhook", async (req, reply) => {
  const expected = telegramWebhookSecret();
  const allowUnsigned = String(process.env.ALLOW_UNSIGNED_TELEGRAM_WEBHOOK ?? "") === "1";
  const isProd = String(process.env.NODE_ENV ?? "").toLowerCase() === "production";
  if (!expected) {
    if (isProd || !allowUnsigned) {
      return reply.code(503).send({ ok: false, error: "TELEGRAM_WEBHOOK_SECRET not configured" });
    }
  } else {
    const got = String(req.headers["x-telegram-bot-api-secret-token"] ?? "");
    if (got !== expected) {
      return reply.code(401).send({ ok: false, error: "Invalid webhook secret" });
    }
  }
  try {
    const result = await handleTelegramUpdate(req.body ?? {});
    return { ok: true, ...result };
  } catch (err) {
    req.log.error({ err }, "telegram webhook failed");
    return reply.code(500).send({
      ok: false,
      error: err instanceof Error ? err.message : "webhook error",
    });
  }
});

app.get("/v1/modules", async () => ({ modules: MODULE_REGISTRY }));

app.get("/v1/commands", async () => ({
  commands: [...commandHandlers.keys()].sort(),
}));

/** Restaurant table QR — guest menu (token is the capability; no session). */
app.get<{ Params: { token: string } }>("/v1/guest/table/:token", async (req, reply) => {
  try {
    const result = await diningGuestOpen(req.params.token);
    if (!result.ok) {
      return reply.code(404).send(result);
    }
    return result;
  } catch (err) {
    req.log.error({ err }, "guest table open failed");
    return reply.code(400).send({
      ok: false,
      error: err instanceof Error ? err.message : "guest table error",
    });
  }
});

const guestOrderBody = z.object({
  menuItemId: z.string().uuid().optional(),
  qty: z.number().int().min(1).max(20).optional(),
  note: z.string().max(200).optional(),
  guestPhone: z.string().max(40).optional(),
  lines: z
    .array(
      z.object({
        menuItemId: z.string().uuid(),
        qty: z.number().int().min(1).max(20),
        note: z.string().max(200).optional(),
      }),
    )
    .max(40)
    .optional(),
  idempotencyKey: z.string().uuid(),
});

app.post<{ Params: { token: string } }>("/v1/guest/table/:token/order", async (req, reply) => {
  const parsed = guestOrderBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    return reply.code(400).send({ ok: false, error: "Invalid order", code: "VALIDATION" });
  }
  const body = parsed.data;
  const lines =
    body.lines ??
    (body.menuItemId ? [{ menuItemId: body.menuItemId, qty: body.qty ?? 1, note: body.note }] : []);
  try {
    const result = await hospGuestOrder({
      token: req.params.token,
      lines,
      guestPhone: body.guestPhone,
      idempotencyKey: body.idempotencyKey,
    });
    if (!result.ok) {
      return reply.code(400).send(result);
    }
    return result;
  } catch (err) {
    req.log.error({ err }, "guest table order failed");
    return reply.code(400).send({
      ok: false,
      error: err instanceof Error ? err.message : "guest order error",
    });
  }
});

/** Guest QR — call waiter / water / request bill (lights the Counter floor). */
app.post<{ Params: { token: string }; Body: { kind?: string } }>(
  "/v1/guest/table/:token/service",
  async (req, reply) => {
    const kind = req.body?.kind;
    if (kind !== "waiter" && kind !== "water" && kind !== "bill") {
      return reply.code(400).send({ ok: false, error: "kind must be waiter, water or bill" });
    }
    const result = await hospGuestServiceCall(req.params.token, kind);
    if (!result.ok) return reply.code(400).send(result);
    return result;
  },
);

/** Guest pre-registration — token is the capability; no session. */
app.get<{ Params: { token: string } }>("/v1/guest/prereg/:token", async (req, reply) => {
  try {
    const result = await guestPreregOpen(req.params.token);
    if (!result.ok) {
      const code = result.code === "EXPIRED" ? 410 : 404;
      return reply.code(code).send(result);
    }
    return result;
  } catch (err) {
    req.log.error({ err }, "guest prereg open failed");
    return reply.code(400).send({
      ok: false,
      error: err instanceof Error ? err.message : "guest prereg error",
    });
  }
});

app.post<{ Params: { token: string } }>("/v1/guest/prereg/:token", async (req, reply) => {
  try {
    const result = await guestPreregSubmit(req.params.token, req.body ?? {});
    if (!result.ok) {
      const code =
        result.code === "EXPIRED" ? 410 : result.code === "NOT_FOUND" ? 404 : 400;
      return reply.code(code).send(result);
    }
    return result;
  } catch (err) {
    req.log.error({ err }, "guest prereg submit failed");
    return reply.code(400).send({
      ok: false,
      error: err instanceof Error ? err.message : "guest prereg error",
    });
  }
});

/** M10 — public trip share open (token is the capability; no session). */
app.get<{ Params: { token: string } }>("/v1/agency/share/:token", async (req, reply) => {
  const fn = commandHandlers.get("agency.trip.share.open");
  if (!fn) return reply.code(500).send({ ok: false, error: "Share open unavailable" });
  const actor: Actor = {
    staffId: "public-share",
    propertyId: "00000000-0000-0000-0000-000000000000",
    tenantId: "public",
    role: "fo_agent",
  };
  const { ctx } = makeCtx(actor);
  try {
    const result = await fn({ token: req.params.token }, ctx);
    if (!result.ok) {
      const code = result.code === "SHARE_EXPIRED" ? 410 : 404;
      return reply.code(code).send(result);
    }
    return result;
  } catch (err) {
    req.log.error({ err }, "agency share open failed");
    return reply.code(400).send({
      ok: false,
      error: err instanceof Error ? err.message : "share open error",
    });
  }
});

app.post<{
  Body: { command: string; input: unknown; actor: Actor };
}>("/v1/command", { bodyLimit: 4 * 1024 * 1024 }, async (req, reply) => {
  const { command, input, actor: bodyActor } = req.body ?? ({} as never);
  if (!command) {
    return reply.code(400).send({ ok: false, error: "command required" });
  }

  const claims = verifyDeskToken(bearerToken(req.headers.authorization));
  if (!claims || !["staff", "owner", "agent", "guide", "driver", "super_admin"].includes(claims.role)) {
    return reply.code(401).send({ ok: false, error: "Valid desk/portal session required" });
  }
  if (claims.role === "hotel_desk") {
    return reply.code(403).send({ ok: false, error: "Staff PIN unlock required before commands" });
  }

  const actor: Actor = {
    propertyId: claims.propertyId,
    tenantId: claims.organizationId ?? claims.propertyId,
    role: normalizeActorRole(
      claims.deskRole || claims.role || bodyActor?.role || "fo_agent",
    ),
    staffId: claims.staffId ?? claims.sub,
    agencyOrgId: claims.agencyOrgId,
    subjectId: claims.subjectId,
  };
  if (bodyActor?.propertyId && bodyActor.propertyId !== claims.propertyId) {
    return reply.code(403).send({ ok: false, error: "Actor property does not match session" });
  }

  const fn = commandHandlers.get(command);
  if (!fn) return reply.code(404).send({ ok: false, error: `Unknown command ${command}` });

  const { ctx, flush } = makeCtx(actor);
  try {
    const result = await fn(input, ctx);
    if (result.ok) flush();
    await runCoreHandlers();
    return result;
  } catch (err) {
    req.log.error({ err, command }, "command failed");
    return reply.code(400).send({
      ok: false,
      error: err instanceof Error ? err.message : "command error",
    });
  }
});

app.get<{
  Querystring: { propertyId?: string; since?: string; limit?: string };
}>("/v1/outbox", async (req, reply) => {
  const since = globalOutbox.clampCursor(Number(req.query.since ?? "0"));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? "50") || 50));
  const propertyId = req.query.propertyId;
  if (!propertyId) {
    return reply.code(400).send({ ok: false, error: "propertyId required" });
  }
  const token = bearerToken(req.headers.authorization);
  const claims = verifyDeskToken(token);
  if (!claims || (claims.role !== "super_admin" && claims.propertyId !== propertyId)) {
    return reply.code(403).send({ ok: false, error: "Outbox property mismatch" });
  }
  const events =
    Number.isFinite(since) && since > 0
      ? globalOutbox.since({
          propertyId,
          afterSeq: since,
          limit,
        })
      : globalOutbox.events.filter((e) => e.propertyId === propertyId).slice(-limit);
  return {
    events,
    receipts: globalOutbox.receipts.size,
    audit: auditBuffer.filter((a) => a.actor.propertyId === propertyId).slice(-50),
    cursor: events.length ? events[events.length - 1]!.seq : since || 0,
    epoch: globalOutbox.epoch,
    serverTime: new Date().toISOString(),
  };
});

/** Server-Sent Events — desk live board. Falls back to /v1/outbox poll on proxy issues. */
app.get<{ Querystring: { propertyId?: string; since?: string; token?: string } }>(
  "/v1/live/stream",
  async (req, reply) => {
    const propertyId = req.query.propertyId;
    if (!propertyId) {
      return reply.code(400).send({ ok: false, error: "propertyId required" });
    }
    let cursor = globalOutbox.clampCursor(Number(req.query.since ?? "0"));

    const reqOrigin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    if (reqOrigin && !isAllowedOrigin(reqOrigin)) {
      return reply.code(403).send({ ok: false, error: "CORS origin not allowed" });
    }

    reply.hijack();
    /* hijack bypasses @fastify/cors — EventSource needs explicit allowlisted ACAO. */
    const headers: Record<string, string> = {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Access-Control-Allow-Headers": "Cache-Control",
      Vary: "Origin",
    };
    if (reqOrigin) {
      headers["Access-Control-Allow-Origin"] = reqOrigin;
      headers["Access-Control-Allow-Credentials"] = "true";
    }
    reply.raw.writeHead(200, headers);

    const send = (event: string, data: unknown) => {
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    send("hello", {
      ok: true,
      propertyId,
      cursor,
      epoch: globalOutbox.epoch,
      serverTime: new Date().toISOString(),
    });

    for (const ev of globalOutbox.since({ propertyId, afterSeq: cursor, limit: 100 })) {
      send("outbox", ev);
      cursor = Math.max(cursor, ev.seq);
    }

    const unsub = globalOutbox.subscribe((ev) => {
      if (ev.propertyId !== propertyId) return;
      if (ev.seq <= cursor) return;
      send("outbox", ev);
      cursor = ev.seq;
    });

    const heartbeat = setInterval(() => {
      send("ping", { t: Date.now(), cursor });
    }, 15_000);

    const cleanup = () => {
      clearInterval(heartbeat);
      unsub();
    };
    req.raw.on("close", cleanup);
    req.raw.on("error", cleanup);
  },
);

app.get<{ Querystring: { propertyId?: string } }>("/v1/settings/snapshot", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  if (getDb()) {
    try {
      const synced = await syncPropertyFromDb(propertyId);
      if (!synced) return reply.code(404).send({ ok: false, error: "PROPERTY_NOT_FOUND" });
      return {
        ok: true,
        property: store.properties.get(propertyId),
        profile: synced.profile,
        roomTypes: synced.roomTypes,
        rooms: synced.rooms,
      };
    } catch (err) {
      req.log.error({ err, propertyId }, "[settings/snapshot] property sync failed");
      return reply.code(500).send({ ok: false, error: "PROPERTY_SYNC_FAILED" });
    }
  }
  const property = store.ensureDemoProperty(propertyId);
  return {
    ok: true,
    property,
    profile: null,
    roomTypes: store.roomTypes.filter((r) => r.propertyId === propertyId),
    rooms: store.rooms.filter((r) => r.propertyId === propertyId),
  };
});

app.get<{ Querystring: { propertyId?: string } }>("/v1/hr/staff", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  store.ensureDemoProperty(propertyId);
  return {
    ok: true,
    staff: store.staff.filter((s) => s.propertyId === propertyId),
  };
});

app.get<{ Querystring: { propertyId?: string } }>("/v1/rates/snapshot", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  const property = store.ensureDemoProperty(propertyId);
  return {
    ok: true,
    property,
    ratePlans: store.ratePlans.filter((p) => p.propertyId === propertyId),
    roomTypes: store.roomTypes.filter((r) => r.propertyId === propertyId),
    rates: store.rates.filter((r) => r.propertyId === propertyId),
  };
});

/** Desk commercial + registry hydrate — agents/guides from v2 vault (ETL from public). */
app.get<{ Querystring: { propertyId?: string } }>(
  "/v1/partners/snapshot",
  async (req, reply) => {
    const propertyId = req.query.propertyId;
    if (!propertyId) {
      return reply.code(400).send({ ok: false, error: "propertyId required" });
    }
    const parsed = z.string().uuid().safeParse(propertyId);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "propertyId must be a UUID" });
    }
    const dbGate = requireDb();
    if (!dbGate.ok) {
      return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    }
    const pid = parsed.data.replace(/'/g, "''");
    try {
      type AgentRow = {
        id: string;
        name: string;
        code: string;
        credit_limit: string | number;
        credit_hold: boolean;
        contact: string | null;
        status: string | null;
        registry_id: string | null;
        registry_status: string | null;
      };
      type GuideRow = {
        id: string;
        name: string;
        tcr: string;
        phone: string | null;
        languages: string[] | null;
        verified: boolean;
        active: boolean;
        registry_id: string | null;
        registry_status: string | null;
      };
      const agents = (await queryRaw(
        `SELECT
           a.id::text AS id,
           a.name,
           a.code,
           a.credit_limit,
           a.credit_hold,
           NULLIF(trim(concat_ws(' · ',
             NULLIF(trim(pa.contact_phone), ''),
             NULLIF(trim(pa.contact_email), '')
           )), '') AS contact,
           COALESCE(pa.status, 'approved') AS status,
           rp.id::text AS registry_id,
           rp.status AS registry_status
         FROM v2.agents a
         LEFT JOIN v2.registry_profiles rp ON rp.id = a.registry_id
         LEFT JOIN v2.etl_id_map m
           ON m.entity = 'agent'
          AND m.property_id = a.property_id
          AND m.v2_id = a.id
         LEFT JOIN public.agents pa
           ON pa.id = COALESCE(m.public_id, a.id)
         WHERE a.property_id = '${pid}'::uuid
         ORDER BY a.name ASC`,
      )) as AgentRow[];
      const guides = (await queryRaw(
        `SELECT
           g.id::text AS id,
           g.full_name AS name,
           g.tcr_license_no AS tcr,
           g.phone,
           g.languages,
           COALESCE(rp.status = 'verified', false) AS verified,
           g.active,
           rp.id::text AS registry_id,
           rp.status AS registry_status
         FROM v2.tour_guides g
         LEFT JOIN v2.registry_profiles rp ON rp.id = g.registry_id
         WHERE g.property_id = '${pid}'::uuid
         ORDER BY g.full_name ASC`,
      )) as GuideRow[];
      return {
        ok: true,
        propertyId: parsed.data,
        agents: (agents ?? []).map((a) => ({
          id: a.id,
          name: cleanAgentDisplayName(a.name) || a.name,
          code: a.code,
          creditLimit: Number(a.credit_limit) || 0,
          creditHold: Boolean(a.credit_hold),
          contact: a.contact ?? "",
          status: a.status ?? "approved",
          registryId: a.registry_id,
          registryStatus: a.registry_status,
        })),
        guides: (guides ?? []).map((g) => ({
          id: g.id,
          name: g.name,
          tcr: g.tcr,
          phone: g.phone ?? "",
          languages: Array.isArray(g.languages) ? g.languages.join(" · ") : "",
          verified: Boolean(g.verified),
          active: Boolean(g.active),
          registryId: g.registry_id,
          registryStatus: g.registry_status,
        })),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "partners snapshot failed";
      req.log.error({ err }, "partners/snapshot failed");
      return reply.code(500).send({ ok: false, error: message });
    }
  },
);

/** Bookings still render when logistics fail to load; the error is logged and returned so the desk can flag it. */
async function loadLogisticsForRead(
  propertyId: string,
  log: { error: (obj: object, msg: string) => void },
): Promise<string | null> {
  try {
    await ensureLogisticsLoaded(propertyId);
    return null;
  } catch (err) {
    log.error({ err, propertyId }, "booking logistics load failed");
    return err instanceof Error ? err.message : "logistics load failed";
  }
}

function enrichBooking(b: (typeof store.bookings)[number]) {
  const guestFolio = store.folios.find((f) => f.bookingId === b.id && f.payerType === "guest");
  const agencyFolio = store.folios.find((f) => f.bookingId === b.id && f.payerType === "agent");
  const mapLines = (
    folioId: string | undefined,
    defaultStream: "master" | "personal",
  ) => {
    if (!folioId) return [];
    const prop = store.properties.get(b.propertyId);
    const taxRates = {
      gstRate: prop?.gstEnabled ? prop.gstRate : 0,
      serviceChargeRate: prop?.scRate ?? 0.1,
      gstApplicable: prop?.gstEnabled ?? false,
    };
    return store.folioLines
      .filter((l) => l.folioId === folioId)
      .map((l) => {
        const hasStored =
          typeof l.totalAmount === "number" && Number.isFinite(l.totalAmount);
        let scAmount = l.scAmount ?? 0;
        let gstAmount = l.gstAmount ?? 0;
        let totalAmount = hasStored ? l.totalAmount! : l.net;
        if (!hasStored && l.sourceType !== "payment") {
          const tax = quoteNight(Math.abs(l.net), "net", taxRates);
          const sign = l.net < 0 ? -1 : 1;
          scAmount = sign * tax.serviceChargeBtn;
          gstAmount = sign * tax.gstBtn;
          totalAmount = sign * tax.totalBtn;
        }
        return {
          id: l.id,
          description: l.description,
          net: l.net,
          scAmount,
          gstAmount,
          totalAmount,
          kind: l.sourceType,
          sourceId: l.sourceId,
          stream: l.stream ?? defaultStream,
        };
      });
  };
  // Agency room+meal must hydrate onto desk master bill (GroupInvoiceModal).
  const folioLines = [
    ...mapLines(guestFolio?.id, "personal"),
    ...mapLines(agencyFolio?.id, "master"),
  ];
  const guest = b.guestId
    ? store.guests.find((g) => g.id === b.guestId)
    : undefined;
  const group = b.groupId
    ? store.groups.find((g) => g.id === b.groupId)
    : undefined;
  const logistics = logisticsFor(b.propertyId, b.id);
  const agencyName =
    logistics?.agencyName?.trim() || b.agencyName?.trim() || group?.name?.trim() || null;
  return {
    ...b,
    guestId: b.guestId,
    agencyName,
    passportOrCid: guest?.passportOrCid ?? null,
    nationality: guest?.nationality ?? null,
    guestPhone: guest?.phone ?? null,
    vip: guest?.vip ?? false,
    logistics,
    roomNumbers: b.lines
      .map((l) => store.rooms.find((r) => r.id === l.roomId)?.number)
      .filter(Boolean),
    unassigned: b.lines.some((l) => !l.roomId),
    folioBalance: guestFolio?.balance ?? 0,
    agencyBalance: agencyFolio?.balance ?? 0,
    folioId: guestFolio?.id,
    agencyFolioId: agencyFolio?.id,
    folioLines,
  };
}

app.get<{ Querystring: { propertyId?: string } }>("/v1/desk/day", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  const property = store.ensureDemoProperty(propertyId);
  const logisticsError = await loadLogisticsForRead(propertyId, req.log);
  const day = property.currentBusinessDate;
  const [y, m, d] = day.split("-").map(Number);
  const tomorrow = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + 1))
    .toISOString()
    .slice(0, 10);

  const mine = store.bookings.filter((b) => b.propertyId === propertyId);
  const arrivals = mine
    .filter((b) => b.checkIn === day && ["confirmed", "held"].includes(b.status))
    .map(enrichBooking);
  const inHouse = mine.filter((b) => b.status === "checked_in").map(enrichBooking);
  const departures = mine
    .filter((b) => b.checkOut === day && b.status === "checked_in")
    .map(enrichBooking);
  const tomorrowArrivals = mine
    .filter((b) => b.checkIn === tomorrow && !["cancelled", "no_show", "expired"].includes(b.status))
    .map(enrichBooking);

  const totalRooms = store.rooms.filter((r) => r.propertyId === propertyId).length;
  const occupied = inHouse.length;
  const dirtyRooms = store.rooms.filter(
    (r) => r.propertyId === propertyId && r.hkStatus === "dirty",
  ).length;
  const openBalances = store.folios.filter(
    (f) => f.propertyId === propertyId && f.balance > 0,
  ).length;

  return {
    ok: true,
    businessDate: day,
    logisticsError,
    kpis: {
      occupancyPct: totalRooms ? Math.round((occupied / totalRooms) * 100) : null,
      arrivalsLeft: arrivals.length,
      departuresLeft: departures.length,
      dirtyRooms,
      openBalances,
    },
    arrivals,
    inHouse,
    departures,
    tomorrow: tomorrowArrivals,
    alerts: [
      ...arrivals
        .filter((a) => a.unassigned)
        .map((a) => ({
          id: `unassigned-${a.id}`,
          severity: "warn",
          text: `Unassigned arrival ${a.confirmationNo} · ${a.guestName}`,
          href: `/stayview?booking=${a.id}`,
        })),
      ...(store.roomTypes.filter((t) => t.propertyId === propertyId).length === 0
        ? [{ id: "no-types", severity: "warn", text: "No room types — open Settings", href: "/settings" }]
        : []),
      ...(store.ratePlans.filter((p) => p.propertyId === propertyId).length === 0
        ? [{ id: "no-rates", severity: "warn", text: "No rate plans — open Rates", href: "/rates" }]
        : []),
    ],
  };
});

app.get<{ Querystring: { propertyId?: string } }>("/v1/stayview/blocks", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  const blocks = store.roomBlocks
    .filter((b) => b.propertyId === propertyId && b.releasedAt == null)
    .map((b) => ({
      id: b.id,
      roomId: b.roomId,
      blockKind: b.blockKind,
      fromDate: b.fromDate,
      toDate: b.toDate,
      reason: b.reason,
    }))
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate));
  const now = Date.now();
  const holds = store.roomHolds
    .filter((h) => h.propertyId === propertyId && Date.parse(h.expiresAt) > now)
    .map((h) => ({
      roomId: h.roomId,
      stayDate: h.stayDate,
      staffId: h.staffId,
      holdToken: h.holdToken,
      expiresAt: h.expiresAt,
    }));
  return { ok: true, blocks, holds };
});

app.get<{ Querystring: { propertyId?: string } }>("/v1/reservations", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  const logisticsError = await loadLogisticsForRead(propertyId, req.log);
  return {
    ok: true,
    logisticsError,
    bookings: store.bookings
      .filter((b) => b.propertyId === propertyId)
      .map(enrichBooking)
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
    roomTypes: store.roomTypes.filter((t) => t.propertyId === propertyId),
    ratePlans: store.ratePlans.filter((p) => p.propertyId === propertyId),
    groups: store.groups.filter((g) => g.propertyId === propertyId),
  };
});

app.get<{ Params: { id: string }; Querystring: { propertyId?: string } }>(
  "/v1/stays/:id",
  async (req, reply) => {
    const propertyId = req.query.propertyId;
    if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
    const booking = store.bookings.find(
      (b) => b.id === req.params.id && b.propertyId === propertyId,
    );
    if (!booking) return reply.code(404).send({ ok: false, error: "Not found" });
    await loadLogisticsForRead(propertyId, req.log);
    const guest = store.guests.find((g) => g.id === booking.guestId);
    const guestFolio = store.folios.find(
      (f) => f.bookingId === booking.id && f.payerType === "guest",
    );
    const agencyFolio = store.folios.find(
      (f) => f.bookingId === booking.id && f.payerType === "agent",
    );
    const rooms = store.rooms.filter((r) => r.propertyId === propertyId);
    const enriched = enrichBooking(booking);
    return {
      ok: true,
      booking: enriched,
      guest: guest ?? null,
      folio: guestFolio ?? null,
      guestFolio: guestFolio ?? null,
      agencyFolio: agencyFolio ?? null,
      folioLines: enriched.folioLines,
      roomTypes: store.roomTypes.filter((t) => t.propertyId === propertyId),
      rooms,
    };
  },
);

app.get<{ Querystring: { propertyId?: string; from?: string; days?: string } }>(
  "/v1/stayview",
  async (req, reply) => {
    const propertyId = req.query.propertyId;
    if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
    const prop = store.ensureDemoProperty(propertyId);
    const from = req.query.from ?? prop.currentBusinessDate;
    const days = Math.min(21, Math.max(1, Number(req.query.days ?? 7)));
    const dates: string[] = [];
    {
      const cur = new Date(from + "T00:00:00Z");
      for (let i = 0; i < days; i++) {
        dates.push(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }
    await loadLogisticsForRead(propertyId, req.log);
    const rooms = store.rooms.filter((r) => r.propertyId === propertyId);
    const types = store.roomTypes.filter((t) => t.propertyId === propertyId);
    const unassigned = store.bookings
      .filter(
        (b) =>
          b.propertyId === propertyId &&
          !["cancelled", "checked_out", "no_show", "expired"].includes(b.status) &&
          b.lines.some((l) => !l.roomId),
      )
      .map(enrichBooking);
    return {
      ok: true,
      from,
      dates,
      roomTypes: types,
      rooms,
      assignments: store.assignments.filter((a) => a.propertyId === propertyId && a.active),
      bookings: store.bookings
        .filter((b) => b.propertyId === propertyId)
        .map(enrichBooking),
      unassigned,
    };
  },
);

app.get<{ Querystring: { propertyId?: string; q?: string } }>("/v1/guests", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  const q = (req.query.q ?? "").trim().toLowerCase();
  let guests = store.guests.filter((g) => g.propertyId === propertyId);
  if (q) {
    guests = guests.filter(
      (g) =>
        g.fullName.toLowerCase().includes(q) ||
        (g.phone ?? "").includes(q) ||
        (g.email ?? "").toLowerCase().includes(q),
    );
  }
  return { ok: true, guests };
});

app.get<{ Querystring: { propertyId?: string } }>("/v1/groups", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  return {
    ok: true,
    groups: store.groups
      .filter((g) => g.propertyId === propertyId)
      .map((g) => ({
        ...g,
        bookingCount: store.bookings.filter((b) => b.groupId === g.id).length,
      })),
  };
});

app.get<{ Querystring: { propertyId?: string } }>("/v1/night-audit/preview", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) return reply.code(400).send({ ok: false, error: "propertyId required" });
  const prop = store.ensureDemoProperty(propertyId);
  const day = prop.currentBusinessDate;
  const mine = store.bookings.filter((b) => b.propertyId === propertyId);
  return {
    ok: true,
    businessDate: day,
    checklist: [
      {
        id: "arrivals",
        label: "Arrivals not checked in",
        count: mine.filter(
          (b) => b.checkIn === day && ["confirmed", "held"].includes(b.status),
        ).length,
      },
      {
        id: "departures",
        label: "Departures still in-house",
        count: mine.filter((b) => b.checkOut === day && b.status === "checked_in").length,
      },
      {
        id: "holds",
        label: "Holds expiring today",
        count: mine.filter((b) => b.status === "held" && b.checkIn <= day).length,
      },
      {
        id: "dirty",
        label: "Dirty vacant rooms",
        count: store.rooms.filter(
          (r) =>
            r.propertyId === propertyId &&
            r.hkStatus === "dirty" &&
            !store.assignments.some(
              (a) =>
                a.active &&
                a.roomId === r.id &&
                a.stayDate === day,
            ),
        ).length,
      },
    ],
  };
});

/** ZKTeco iClock / ADMS push — handshake */
app.get<{
  Querystring: { SN?: string; sn?: string; options?: string };
}>("/iclock/cdata", async (req, reply) => {
  const sn = req.query.SN ?? req.query.sn ?? "UNKNOWN";
  reply.type("text/plain");
  return admsHandshakeBody(sn);
});

const DEFAULT_SHIFTS = [
  {
    id: "morning",
    code: "morning",
    startTime: "08:00",
    endTime: "16:00",
    graceMinutes: 10,
  },
  {
    id: "evening",
    code: "evening",
    startTime: "14:00",
    endTime: "22:00",
    graceMinutes: 10,
  },
  {
    id: "night",
    code: "night",
    startTime: "22:00",
    endTime: "06:00",
    graceMinutes: 10,
  },
];

/** ZKTeco ATTLOG push — persists to v2.attendance_punches when DATABASE_URL is set. */
app.post<{
  Querystring: { SN?: string; sn?: string; table?: string };
}>("/iclock/cdata", async (req, reply) => {
  const sn = req.query.SN ?? req.query.sn ?? "UNKNOWN";
  const table = (req.query.table ?? "").toUpperCase();
  reply.type("text/plain");
  // ZKTeco ADMS law: plaintext OK + newline or device crash / halt punch memory.
  const OK = "OK\n";
  if (table && table !== "ATTLOG") {
    return OK;
  }
  const body =
    typeof req.body === "string"
      ? req.body
      : Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : String(req.body ?? "");
  const punches = parseAttlogBody(body);
  const dbGate = requireDb();
  if (!dbGate.ok) {
    app.log.warn(
      { count: punches.length, sn },
      "ADMS ATTLOG dropped — DATABASE_REQUIRED (no memory punch log)",
    );
    return OK;
  }
  let propertyId: string | null = null;
  if (sn && sn !== "UNKNOWN") {
    try {
      const mapped = await queryParams<{ property_id: string }>(
        `SELECT property_id FROM v2.attendance_devices WHERE device_sn = $1 AND active = true LIMIT 1`,
        [sn],
      );
      if (mapped[0]?.property_id) {
        propertyId = mapped[0].property_id;
        void queryParams(
          `UPDATE v2.attendance_devices SET last_seen_at = now() WHERE device_sn = $1`,
          [sn],
        ).catch(() => {});
      }
    } catch {
      /* 0025_dot_compliance_core_hr.sql not yet applied — fall through safely */
    }
  }
  if (!propertyId) {
    propertyId = await resolveDefaultPropertyId(dbGate.db);
    if (propertyId && sn && sn !== "UNKNOWN") {
      app.log.warn({ sn, propertyId }, "ADMS device SN not mapped in v2.attendance_devices — using default property");
    }
  }
  if (!propertyId) {
    app.log.error({ sn }, "ADMS ATTLOG dropped — no v2.properties row");
    return OK;
  }
  const rows = punches.map((p) => {
    const shift = pickShiftForPunch(p.punchedAtIso, DEFAULT_SHIFTS);
    const late = shift ? lateMinutesForPunch(p.punchedAtIso, shift) : 0;
    return {
      propertyId,
      deviceSn: sn,
      employeeCode: p.employeeCode,
      punchedAt: new Date(p.punchedAtIso),
      punchType: p.punchType,
      verifyMode: p.verifyMode,
      rawLine: p.rawLine,
      lateMinutes: late,
    };
  });
  try {
    await insertAttendancePunches(dbGate.db, rows);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    app.log.error({ err: msg, sn }, "ADMS ATTLOG persist failed");
  }
  return OK;
});

app.get<{ Querystring: { propertyId?: string } }>(
  "/v1/hr/punches",
  async (req, reply) => {
    const propertyId = req.query.propertyId;
    if (!propertyId) {
      return reply.code(400).send({ ok: false, error: "propertyId required" });
    }
    const dbGate = requireDb();
    if (!dbGate.ok) {
      return reply.code(503).send({ ok: false, error: dbGate.error });
    }
    const punches = await listAttendancePunches(dbGate.db, propertyId);
    return { ok: true, punches };
  },
);

app.get<{ Querystring: { propertyId?: string } }>(
  "/v1/procurement/advances",
  async (req, reply) => {
    const propertyId = req.query.propertyId;
    if (!propertyId) {
      return reply.code(400).send({ ok: false, error: "propertyId required" });
    }
    const result = await getProcurementAdvances(propertyId);
    if (!result.ok) {
      return reply.code(503).send({ ok: false, error: result.error });
    }
    return { ok: true, advances: result.advances };
  },
);

app.get<{ Querystring: { propertyId?: string } }>(
  "/v1/finance/till",
  async (req, reply) => {
    const propertyId = req.query.propertyId;
    if (!propertyId) {
      return reply.code(400).send({ ok: false, error: "propertyId required" });
    }
    const dbGate = requireDb();
    if (!dbGate.ok) {
      return reply.code(503).send({ ok: false, error: dbGate.error });
    }
    const till = await getOpenTillBalance(dbGate.db, propertyId);
    return { ok: true, ...till };
  },
);

app.get<{
  Querystring: { propertyId?: string; asOfDate?: string };
}>("/v1/compliance/immigration-manifest", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) {
    return reply.code(400).send({ ok: false, error: "propertyId required" });
  }
  const claims = (req as unknown as { deskClaims?: DeskTokenClaims }).deskClaims;
  if (!claims || claims.role === "hotel_desk") {
    return reply.code(403).send({ ok: false, error: "Staff PIN unlock required" });
  }
  const asOfDate =
    req.query.asOfDate ?? new Date().toISOString().slice(0, 10);
  const { ctx, flush } = makeCtx({
    staffId: claims.staffId ?? claims.sub,
    role: normalizeActorRole(claims.deskRole || claims.role),
    propertyId,
    tenantId: claims.organizationId ?? propertyId,
  });
  const fn = commandHandlers.get("compliance.immigrationManifest");
  if (!fn) {
    return reply.code(500).send({ ok: false, error: "COMMAND_MISSING" });
  }
  try {
    const result = await fn({ propertyId, asOfDate }, ctx);
    if (result.ok) flush();
    if (!result.ok) {
      const status = result.error === "DATABASE_REQUIRED" ? 503 : 400;
      return reply.code(status).send(result);
    }
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "immigration-manifest failed");
    return reply.code(500).send({ ok: false, error: "MANIFEST_FAILED" });
  }
});

app.get<{ Querystring: { propertyId?: string } }>("/v1/pos/catalog", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) {
    return reply.code(400).send({ ok: false, error: "propertyId required" });
  }
  const { outletId } = store.ensurePosCatalog(propertyId);
  const hydrated = await hydratePosMenuFromPublicDb(propertyId);
  return {
    ok: true,
    outletId,
    menuSource: hydrated.source,
    menuCount: hydrated.count,
    outlets: store.outlets.filter((o) => o.propertyId === propertyId),
    menu: store.menuItems.filter(
      (m) => m.propertyId === propertyId && m.active && !m.eightySixed,
    ),
    shift:
      store.posShifts.find(
        (s) => s.propertyId === propertyId && s.status === "open",
      ) ?? null,
    unsettledCount: store.posOrders.filter(
      (o) =>
        o.propertyId === propertyId &&
        (o.status === "open" || o.status === "fired" || o.status === "billed"),
    ).length,
  };
});

app.get<{ Querystring: { propertyId?: string } }>("/v1/kds/tickets", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) {
    return reply.code(400).send({ ok: false, error: "propertyId required" });
  }
  return {
    ok: true,
    tickets: store.kotTickets
      .filter((t) => t.propertyId === propertyId)
      .sort((a, b) => a.createdAt - b.createdAt),
  };
});

/** Cheap catalog revision poll (adapted from GoKora /api/v2/catalog/rev). */
app.get<{ Querystring: { propertyId?: string } }>("/v1/catalog/rev", async (req, reply) => {
  const propertyId = req.query.propertyId;
  if (!propertyId) {
    return reply.code(400).send({ ok: false, error: "propertyId required" });
  }
  const db = getDb();
  if (!db) {
    return { ok: true, propertyId, catalogRev: 1 };
  }
  try {
    const rows = await queryParams<{ catalog_rev: string | number }>(
      `SELECT catalog_rev FROM v2.properties WHERE id = $1::uuid LIMIT 1`,
      [propertyId],
    );
    return { ok: true, propertyId, catalogRev: Number(rows[0]?.catalog_rev ?? 1) };
  } catch {
    return { ok: true, propertyId, catalogRev: 1 };
  }
});

/** Fail-closed Coolify cron trigger (Bearer CRON_SECRET required). */
app.post("/v1/cron/tick", async (req, reply) => {
  const expected = (process.env.CRON_SECRET ?? "").trim();
  if (!expected) {
    return reply.code(503).send({ ok: false, error: "CRON_SECRET not configured" });
  }
  const got = bearerToken(req.headers.authorization);
  if (!got || got !== expected) {
    return reply.code(401).send({ ok: false, error: "Invalid cron secret" });
  }
  const db = getDb();
  let expiringDocs = 0;
  if (db) {
    try {
      const rows = await queryParams<{ cnt: string | number }>(
        `SELECT count(*)::int AS cnt FROM v2.property_compliance_documents
         WHERE status = 'active' AND expiry_date IS NOT NULL AND expiry_date <= (now()::date + 30)`,
      );
      expiringDocs = Number(rows[0]?.cnt ?? 0);
    } catch {
      /* 0025_dot_compliance_core_hr.sql not yet applied */
    }
  }
  return {
    ok: true,
    ranAt: new Date().toISOString(),
    expiringComplianceDocs30d: expiringDocs,
  };
});

registerOpsRestRoutes(app, makeCtx);

const port = Number(process.env.PORT ?? 4200);

async function main() {
  const url = getDatabaseUrl();
  if (url) {
    initDbFromEnv();
    await assertNoPublicBookingsAccess((sqlText) => queryRaw(sqlText));
    app.log.info("DATABASE_URL bound — ops-law writes use schema v2 (ADR 001 guard ok)");
    const db = getDb();
    if (db) {
      const hydrated = await loadFrontOfficeSnapshot(db);
      if (!hydrated.ok) {
        app.log.error({ err: hydrated.error }, "FO PG boot hydrate failed");
      } else {
        const counts = store.applyFrontOfficeSnapshot(hydrated.data);
        app.log.info(
          counts,
          "FO memory hydrated from Postgres (bookings/folios/lines/assignments)",
        );
      }
      const hermes = await loadHermesSnapshot(db);
      if (!hermes.ok) {
        app.log.error({ err: hermes.error }, "Hermes PG boot hydrate failed");
      } else {
        const hermesCounts = store.applyHermesSnapshot({
          pairTokens: hermes.data.pairTokens.map((t) => ({
            ...t,
            role: t.role as
              | "fo"
              | "manager"
              | "hk"
              | "kitchen"
              | "gm"
              | "agent",
          })),
          chats: hermes.data.chats.map((c) => ({
            ...c,
            chatType: (c.chatType === "group" || c.chatType === "supergroup"
              ? c.chatType
              : "private") as "private" | "group" | "supergroup",
            role: c.role as
              | "fo"
              | "manager"
              | "hk"
              | "kitchen"
              | "gm"
              | "agent",
            status: (c.status === "paused" || c.status === "revoked"
              ? c.status
              : "active") as "active" | "paused" | "revoked",
          })),
          events: hermes.data.events.map((e) => ({
            ...e,
            direction: (e.direction === "out" || e.direction === "system"
              ? e.direction
              : "in") as "in" | "out" | "system",
          })),
          docDrafts: hermes.data.docDrafts.map((d) => {
            const kind = (d.kind === "sdf" ? "sdf" : "passport") as "passport" | "sdf";
            const ocrRaw = d.ocr as {
              kind?: "passport" | "sdf";
              fullName?: string;
              passportOrCid?: string;
              nationality?: string;
              sdfRef?: string;
              confidence?: number;
            };
            return {
              ...d,
              kind,
              status: (d.status === "applied" || d.status === "discarded"
                ? d.status
                : "pending") as "pending" | "applied" | "discarded",
              ocr: {
                ...ocrRaw,
                kind: ocrRaw.kind === "sdf" || ocrRaw.kind === "passport" ? ocrRaw.kind : kind,
              },
            };
          }),
          staffLinks: hermes.data.staffLinks.map((l) => ({
            ...l,
            role: l.role as "fo" | "manager" | "hk" | "kitchen" | "gm",
          })),
          topics: hermes.data.topics.map((t) => ({
            ...t,
            kind: t.kind as
              | "front_office"
              | "housekeeping"
              | "kitchen_pos"
              | "management_audit"
              | "guides_drivers",
          })),
        });
        app.log.info(hermesCounts, "Hermes memory hydrated from Postgres");
      }
    }
  } else {
    app.log.warn(
      "No DATABASE_URL — hard-law commands return DATABASE_REQUIRED (no memory fallback)",
    );
  }
  await app.listen({ port, host: "0.0.0.0" });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "Shutting down hos-v2-api gracefully");
    try {
      await app.close();
      await closeDb();
    } catch (err) {
      app.log.error({ err }, "Error during graceful shutdown");
    }
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
