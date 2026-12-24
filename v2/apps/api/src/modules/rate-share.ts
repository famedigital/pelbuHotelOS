/**
 * Rate sheet share links + property logo.
 *
 *   command rates.shareCreate              staff freeze a sheet as quoted → short code (MoU: one-time code)
 *   GET  /v1/rate-share/:code              public sheet (MoU: gate info only)
 *   POST /v1/rate-share/:code/unlock       MoU contact + code check, then typed-name acceptance
 *   GET  /r/:code                          link preview page (tenant title + logo), forwards to /rates/s/:code
 *   POST /v1/brand/logo                    upload the hotel logo (settings:write)
 *   POST /v1/brand/logo/remove             remove it (settings:write)
 *   GET  /v1/brand/logo/:propertyId        logo bytes — public for previews, print and shared sheets
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { queryParams, requireDb, withSqlTransaction } from "@hos-v2/db";
import { normalizeActorRole, permission, roleAllows } from "@hos-v2/domain";
import { assertPermission, assertProperty, idempotencyKeySchema } from "../platform/command.js";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { registerCommand } from "./registry.js";

const PUBLIC_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MOU_TTL_MS = 15 * 60 * 1000;
const MOU_MAX_ATTEMPTS = 5;
const MAX_PACK_BYTES = 600_000;
const MAX_LOGO_BYTES = 1024 * 1024;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const CODE_RE = /^[A-Za-z0-9]{8,16}$/;

type Audience = "public_b2b" | "selected" | "mou";

type LinkRow = {
  id: string;
  property_id: string;
  property_name: string;
  audience: Audience;
  title: string;
  season: string;
  meal_plan: string;
  pack: Record<string, unknown>;
  mou_code_hash: string | null;
  mou_contact: string | null;
  mou_failed_attempts: number;
  accepted_signer: string | null;
  accepted_at: string | null;
  expires_at: string;
  revoked_at: string | null;
  logo_sha: string | null;
};

const SELECT_LINK = `
  SELECT l.id::text, l.property_id::text, p.name AS property_name, l.audience, l.title, l.season, l.meal_plan,
         l.pack, l.mou_code_hash, l.mou_contact, l.mou_failed_attempts, l.accepted_signer,
         l.accepted_at::text, l.expires_at::text, l.revoked_at::text, lg.sha256 AS logo_sha
  FROM v2.rate_share_links l
  JOIN v2.properties p ON p.id = l.property_id
  LEFT JOIN v2.property_logos lg ON lg.property_id = l.property_id`;

function newCode(len = 10): string {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  return out;
}

function mouHash(linkId: string, code: string): string {
  return createHash("sha256").update(`${linkId}:${code.trim()}`).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && ab.length > 0 && timingSafeEqual(ab, bb);
}

/** Contact typed by the agent must match the MoU agent's phone (last 6+ digits) or email on file. */
export function mouContactMatches(typed: string, onFile: string): boolean {
  const t = typed.trim().toLowerCase();
  const f = onFile.trim().toLowerCase();
  if (!t || !f) return false;
  if (t.includes("@")) return f.split(/\s+/).includes(t);
  const digits = t.replace(/\D/g, "");
  return digits.length >= 6 && f.replace(/\D/g, "").includes(digits);
}

export function maskContact(onFile: string): string {
  const email = onFile.match(/[\w.+-]+@[\w.-]+/)?.[0];
  if (email) {
    const [user = "", domain = ""] = email.split("@");
    return `${user.slice(0, 2)}***@${domain}`;
  }
  const digits = onFile.replace(/\D/g, "");
  return digits.length >= 6 ? `•••${digits.slice(-4)}` : "on file with the hotel";
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function publicBase(req: FastifyRequest): string {
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(",")[0]!.trim();
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? "http" : "https"}://${host}`;
}

function logoPath(propertyId: string, sha: string): string {
  return `/v1/brand/logo/${propertyId}?v=${sha.slice(0, 8)}`;
}

function bankQrPath(propertyId: string, sha: string): string {
  return `/v1/brand/bank-qr/${propertyId}?v=${sha.slice(0, 8)}`;
}

function linkState(row: LinkRow): "ok" | "expired" | "revoked" {
  if (row.revoked_at) return "revoked";
  if (Date.parse(row.expires_at) <= Date.now()) return "expired";
  return "ok";
}

async function loadLink(code: string): Promise<LinkRow | null> {
  if (!CODE_RE.test(code)) return null;
  const rows = await queryParams<LinkRow>(`${SELECT_LINK} WHERE l.code = $1`, [code]);
  return rows[0] ?? null;
}

class ShareError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

const packSchema = z
  .object({
    brand: z.object({ name: z.string().trim().min(1).max(200) }).passthrough(),
    rows: z.array(z.unknown()).max(300),
    cards: z.array(z.unknown()).min(1).max(40),
    agent: z.object({ name: z.string() }).passthrough().optional(),
  })
  .passthrough();

registerCommand("rates.shareCreate", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      audience: z.enum(["public_b2b", "selected", "mou"]),
      season: z.enum(["peak", "lean"]),
      mealPlan: z.enum(["EP", "CP", "MAP", "AP"]),
      agentId: z.string().uuid().optional().nullable(),
      pack: packSchema,
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("rates", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  if (input.audience === "mou" && !input.agentId) {
    return { ok: false, error: "Pick the MoU agent", code: "VALIDATION" };
  }
  const pack: Record<string, unknown> = { ...input.pack };
  if (JSON.stringify(pack).length > MAX_PACK_BYTES) {
    return { ok: false, error: "Rate sheet is too large to share — select fewer cards", code: "VALIDATION" };
  }
  try {
    const result = await withSqlTransaction(async (tx) => {
      const replay = await tx<{ code: string; expires_at: string; audience: Audience }>(
        `SELECT code, expires_at::text, audience FROM v2.rate_share_links
          WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [input.propertyId, input.idempotencyKey],
      );
      if (replay[0]) {
        return { code: replay[0].code, expiresAt: replay[0].expires_at, mouCode: null as string | null, replayed: true };
      }
      const prop = await tx<{ name: string }>(`SELECT name FROM v2.properties WHERE id = $1::uuid`, [input.propertyId]);
      if (!prop[0]) throw new Error("PROPERTY_NOT_FOUND");
      const brand = { ...(pack.brand as Record<string, unknown>), name: prop[0].name, propertyId: input.propertyId };
      pack.brand = brand;

      let mouContact: string | null = null;
      if (input.audience === "mou") {
        const agent = await tx<{ name: string; phone: string | null; email: string | null }>(
          `SELECT name, phone, email FROM v2.agents WHERE id = $1::uuid AND property_id = $2::uuid`,
          [input.agentId, input.propertyId],
        );
        if (!agent[0]) throw new ShareError("MoU agent not found at this hotel", "NOT_FOUND");
        mouContact = [agent[0].phone, agent[0].email].filter((v) => v && v.trim()).join(" ").trim();
        if (!mouContact) throw new ShareError("Add the agent's phone or email before sending MoU rates", "VALIDATION");
        pack.agent = { ...((pack.agent as Record<string, unknown>) ?? {}), name: agent[0].name, contact: "" };
      } else {
        delete pack.agent;
      }

      const title =
        input.audience === "mou"
          ? `${prop[0].name} · MoU rates`
          : `${prop[0].name} · Rate sheet · ${input.season === "peak" ? "Peak" : "Lean"} ${input.mealPlan}`;
      const expiresAt = new Date(Date.now() + (input.audience === "mou" ? MOU_TTL_MS : PUBLIC_TTL_MS)).toISOString();
      const id = (await tx<{ id: string }>(`SELECT gen_random_uuid()::text AS id`))[0]!.id;
      const mouCode = input.audience === "mou" ? String(randomInt(100000, 1000000)) : null;

      for (let attempt = 0; attempt < 4; attempt++) {
        const code = newCode();
        const ins = await tx<{ code: string }>(
          `INSERT INTO v2.rate_share_links
             (id, property_id, code, audience, title, season, meal_plan, agent_id, pack,
              mou_code_hash, mou_contact, expires_at, created_by, idempotency_key)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid, $9::jsonb, $10, $11, $12::timestamptz, $13, $14::uuid)
           ON CONFLICT (code) DO NOTHING
           RETURNING code`,
          [
            id,
            input.propertyId,
            code,
            input.audience,
            title,
            input.season,
            input.mealPlan,
            input.audience === "mou" ? input.agentId : null,
            JSON.stringify(pack),
            mouCode ? mouHash(id, mouCode) : null,
            mouContact,
            expiresAt,
            ctx.actor.staffId,
            input.idempotencyKey,
          ],
        );
        if (ins[0]) return { code: ins[0].code, expiresAt, mouCode, replayed: false };
      }
      throw new Error("SHARE_CODE_EXHAUSTED");
    });
    ctx.audit({ action: "rates.shareCreate", entityType: "rate_share_link", after: { code: result.code, audience: input.audience } });
    return {
      ok: true,
      data: {
        code: result.code,
        path: `/r/${result.code}`,
        expiresAt: result.expiresAt,
        mouCode: result.mouCode,
        replayed: result.replayed,
      },
    };
  } catch (err) {
    if (err instanceof ShareError) return { ok: false, error: err.message, code: err.code };
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[rate-share] create failed", { propertyId: input.propertyId, err: msg });
    return { ok: false, error: "Share link could not be created", code: "PERSIST" };
  }
});

function sheetPayload(row: LinkRow) {
  return {
    ok: true as const,
    audience: row.audience,
    title: row.title,
    propertyName: row.property_name,
    expiresAt: row.expires_at,
    signedBy: row.accepted_signer,
    pack: row.pack,
  };
}

function sendLinkState(reply: FastifyReply, state: "expired" | "revoked") {
  return reply
    .code(410)
    .send({ ok: false, error: state === "expired" ? "This link has expired — ask the hotel for a new one" : "This link was withdrawn by the hotel" });
}

const unlockSchema = z.object({
  contact: z.string().trim().min(3).max(160),
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code"),
  signerName: z.string().trim().max(120).optional(),
});

function staffClaims(req: FastifyRequest, reply: FastifyReply, propertyId: string) {
  const claims = verifyDeskToken(bearerToken(req.headers.authorization));
  if (!claims || (claims.role !== "staff" && claims.role !== "owner")) {
    void reply.code(403).send({ ok: false, error: "Hotel staff session required" });
    return null;
  }
  if (claims.propertyId !== propertyId) {
    void reply.code(403).send({ ok: false, error: "Property does not match active session" });
    return null;
  }
  if (!roleAllows(normalizeActorRole(claims.deskRole ?? claims.role), permission("settings", "write"))) {
    void reply.code(403).send({ ok: false, error: "Forbidden: settings" });
    return null;
  }
  return claims;
}

function sniffImage(buf: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

const logoUploadSchema = z
  .object({
    propertyId: z.string().uuid(),
    mime: z.enum(["image/jpeg", "image/png", "image/webp"]),
    dataBase64: z.string().min(16),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

function firstPhotoPath(pack: Record<string, unknown>): string | null {
  const rows = Array.isArray(pack.rows) ? (pack.rows as { photos?: unknown }[]) : [];
  for (const r of rows) {
    const p = Array.isArray(r.photos) ? r.photos.find((x): x is string => typeof x === "string" && x.length > 0) : null;
    if (p) return p;
  }
  return null;
}

export function previewHtml(input: {
  title: string;
  description: string;
  image: string | null;
  url: string;
  target: string;
}): string {
  const t = escapeHtml(input.title);
  const d = escapeHtml(input.description);
  const img = input.image ? escapeHtml(input.image) : null;
  const target = escapeHtml(input.target);
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${escapeHtml(input.title.split(" · ")[0] ?? input.title)}">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${escapeHtml(input.url)}">
${img ? `<meta property="og:image" content="${img}">\n<meta name="twitter:image" content="${img}">` : ""}
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0;url=${target}">
</head><body>
<p><a href="${target}">${t}</a></p>
<script>location.replace(${JSON.stringify(input.target)});</script>
</body></html>`;
}

export async function registerRateShareRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { code: string } }>("/r/:code", async (req, reply) => {
    const code = req.params.code;
    const target = `/rates/s/${encodeURIComponent(code)}`;
    const base = publicBase(req);
    reply.header("Cache-Control", "public, max-age=300");
    if (!requireDb().ok || !CODE_RE.test(code)) {
      return reply.type("text/html; charset=utf-8").send(
        previewHtml({ title: "Rate sheet", description: "Link unavailable", image: null, url: `${base}/r/${code}`, target }),
      );
    }
    try {
      const row = await loadLink(code);
      if (!row) {
        return reply
          .code(404)
          .type("text/html; charset=utf-8")
          .send(previewHtml({ title: "Rate sheet", description: "Link not found", image: null, url: `${base}/r/${code}`, target }));
      }
      const state = linkState(row);
      const plan = `${row.season === "peak" ? "Peak" : "Lean"} season · ${row.meal_plan}`;
      const description =
        state !== "ok"
          ? "This link has expired — ask the hotel for a new one"
          : row.audience === "mou"
            ? "Confidential MoU rates — verify with the code from the hotel"
            : `Room tariff · ${plan} · tap to view, print or save PDF`;
      const photo = firstPhotoPath(row.pack);
      const image = row.logo_sha
        ? `${base}${logoPath(row.property_id, row.logo_sha)}`
        : photo
          ? photo.startsWith("http")
            ? photo
            : `${base}${photo}`
          : null;
      return reply.type("text/html; charset=utf-8").send(
        previewHtml({
          title: row.audience === "mou" ? `${row.property_name} · MoU rates` : `${row.property_name} · Rate sheet`,
          description,
          image,
          url: `${base}/r/${code}`,
          target,
        }),
      );
    } catch (err) {
      req.log.error({ err, code }, "[rate-share] preview failed");
      return reply
        .code(500)
        .type("text/html; charset=utf-8")
        .send(previewHtml({ title: "Rate sheet", description: "Try again shortly", image: null, url: `${base}/r/${code}`, target }));
    }
  });

  app.get<{ Params: { code: string } }>("/v1/rate-share/:code", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    try {
      const row = await loadLink(req.params.code);
      if (!row) return reply.code(404).send({ ok: false, error: "Link not found" });
      const state = linkState(row);
      if (state !== "ok") return sendLinkState(reply, state);
      reply.header("Cache-Control", "no-store");
      if (row.audience === "mou") {
        const pack = row.pack as { agent?: { name?: string } };
        return {
          ok: true,
          audience: "mou",
          requiresVerify: true,
          title: row.title,
          propertyName: row.property_name,
          agentName: pack.agent?.name ?? "",
          contactHint: maskContact(row.mou_contact ?? ""),
          locked: row.mou_failed_attempts >= MOU_MAX_ATTEMPTS,
          expiresAt: row.expires_at,
        };
      }
      return sheetPayload(row);
    } catch (err) {
      req.log.error({ err }, "[rate-share] open failed");
      return reply.code(500).send({ ok: false, error: "Rate sheet could not load" });
    }
  });

  app.post<{ Params: { code: string } }>("/v1/rate-share/:code/unlock", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const parsed = unlockSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request" });
    if (!CODE_RE.test(req.params.code)) return reply.code(404).send({ ok: false, error: "Link not found" });
    try {
      const out = await withSqlTransaction(async (tx) => {
        const rows = await tx<LinkRow>(`${SELECT_LINK} WHERE l.code = $1 FOR UPDATE OF l`, [req.params.code]);
        const row = rows[0];
        if (!row) return { status: 404, body: { ok: false, error: "Link not found" } };
        const state = linkState(row);
        if (state !== "ok") {
          return { status: 410, body: { ok: false, error: state === "expired" ? "This link has expired — ask the hotel for a new one" : "This link was withdrawn by the hotel" } };
        }
        if (row.audience !== "mou") return { status: 200, body: sheetPayload(row) };
        if (row.mou_failed_attempts >= MOU_MAX_ATTEMPTS) {
          return { status: 423, body: { ok: false, error: "Too many wrong attempts — ask the hotel for a new link" } };
        }
        const contactOk = mouContactMatches(parsed.data.contact, row.mou_contact ?? "");
        const codeOk = row.mou_code_hash != null && safeEqualHex(mouHash(row.id, parsed.data.code), row.mou_code_hash);
        if (!contactOk || !codeOk) {
          await tx(`UPDATE v2.rate_share_links SET mou_failed_attempts = mou_failed_attempts + 1 WHERE id = $1::uuid`, [row.id]);
          const left = MOU_MAX_ATTEMPTS - row.mou_failed_attempts - 1;
          return {
            status: 403,
            body: {
              ok: false,
              error: !contactOk ? "Contact does not match the agency on file" : "Wrong verification code",
              attemptsLeft: Math.max(0, left),
            },
          };
        }
        if (row.accepted_at) return { status: 200, body: sheetPayload(row) };
        const signer = parsed.data.signerName?.trim() ?? "";
        if (signer.length < 2) return { status: 200, body: { ok: true, needsSign: true } };
        await tx(
          `UPDATE v2.rate_share_links SET accepted_signer = $2, accepted_contact = $3, accepted_at = now() WHERE id = $1::uuid`,
          [row.id, signer, parsed.data.contact],
        );
        await tx(
          `INSERT INTO v2.audit_log (property_id, actor_role, action, entity_type, entity_id, after)
           VALUES ($1::uuid, 'agent', 'rate_share.mou_accepted', 'rate_share_link', $2::uuid, $3::jsonb)`,
          [row.property_id, row.id, JSON.stringify({ signer, contact: parsed.data.contact })],
        );
        return { status: 200, body: { ...sheetPayload(row), signedBy: signer } };
      });
      reply.header("Cache-Control", "no-store");
      return reply.code(out.status).send(out.body);
    } catch (err) {
      req.log.error({ err }, "[rate-share] unlock failed");
      return reply.code(500).send({ ok: false, error: "Verification failed — try again" });
    }
  });

  app.post("/v1/brand/logo", { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const parsed = logoUploadSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const input = parsed.data;
    const claims = staffClaims(req, reply, input.propertyId);
    if (!claims) return reply;
    const buf = Buffer.from(input.dataBase64.replace(/^data:[^;]+;base64,/, ""), "base64");
    if (buf.length === 0) return reply.code(400).send({ ok: false, error: "Empty file" });
    if (buf.length > MAX_LOGO_BYTES) return reply.code(413).send({ ok: false, error: "Logo is larger than 1 MB — resize and retry" });
    if (sniffImage(buf) !== input.mime) {
      return reply.code(415).send({ ok: false, error: "File content is not a JPEG, PNG or WebP image" });
    }
    const sha = createHash("sha256").update(buf).digest("hex");
    try {
      const url = logoPath(input.propertyId, sha);
      await withSqlTransaction(async (tx) => {
        await tx(`SELECT id FROM v2.properties WHERE id = $1::uuid FOR UPDATE`, [input.propertyId]);
        await tx(
          `INSERT INTO v2.property_logos (property_id, mime, byte_size, sha256, content, uploaded_by, updated_at)
           VALUES ($1::uuid, $2, $3, $4, $5, $6, now())
           ON CONFLICT (property_id) DO UPDATE SET mime = EXCLUDED.mime, byte_size = EXCLUDED.byte_size,
             sha256 = EXCLUDED.sha256, content = EXCLUDED.content, uploaded_by = EXCLUDED.uploaded_by, updated_at = now()`,
          [input.propertyId, input.mime, buf.length, sha, buf, claims.staffId ?? claims.sub],
        );
        await tx(`UPDATE v2.properties SET logo_url = $2, updated_at = now() WHERE id = $1::uuid`, [input.propertyId, url]);
      });
      return { ok: true, logoUrl: url };
    } catch (err) {
      req.log.error({ err, propertyId: input.propertyId }, "[brand] logo upload failed");
      return reply.code(500).send({ ok: false, error: "Logo upload failed" });
    }
  });

  app.post("/v1/brand/logo/remove", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const parsed = z.object({ propertyId: z.string().uuid() }).strict().safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ ok: false, error: "propertyId required" });
    const claims = staffClaims(req, reply, parsed.data.propertyId);
    if (!claims) return reply;
    try {
      await withSqlTransaction(async (tx) => {
        await tx(`SELECT id FROM v2.properties WHERE id = $1::uuid FOR UPDATE`, [parsed.data.propertyId]);
        await tx(`DELETE FROM v2.property_logos WHERE property_id = $1::uuid`, [parsed.data.propertyId]);
        await tx(
          `UPDATE v2.properties SET logo_url = NULL, updated_at = now()
            WHERE id = $1::uuid AND logo_url LIKE '/v1/brand/logo/%'`,
          [parsed.data.propertyId],
        );
      });
      return { ok: true };
    } catch (err) {
      req.log.error({ err, propertyId: parsed.data.propertyId }, "[brand] logo remove failed");
      return reply.code(500).send({ ok: false, error: "Logo could not be removed" });
    }
  });

  app.get<{ Params: { propertyId: string } }>("/v1/brand/logo/:propertyId", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const id = z.string().uuid().safeParse(req.params.propertyId);
    if (!id.success) return reply.code(400).send({ ok: false, error: "Valid property id required" });
    try {
      const rows = await queryParams<{ mime: string; content: Buffer }>(
        `SELECT mime, content FROM v2.property_logos WHERE property_id = $1::uuid`,
        [id.data],
      );
      if (!rows[0]) return reply.code(404).send({ ok: false, error: "No logo" });
      reply.header("Cache-Control", "public, max-age=86400");
      reply.header("Content-Disposition", "inline");
      return reply.type(rows[0].mime).send(Buffer.from(rows[0].content));
    } catch (err) {
      req.log.error({ err }, "[brand] logo read failed");
      return reply.code(500).send({ ok: false, error: "Logo could not load" });
    }
  });

  app.post("/v1/brand/bank-qr", { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const parsed = logoUploadSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const input = parsed.data;
    const claims = staffClaims(req, reply, input.propertyId);
    if (!claims) return reply;
    const buf = Buffer.from(input.dataBase64.replace(/^data:[^;]+;base64,/, ""), "base64");
    if (buf.length === 0) return reply.code(400).send({ ok: false, error: "Empty file" });
    if (buf.length > MAX_LOGO_BYTES) return reply.code(413).send({ ok: false, error: "QR is larger than 1 MB — resize and retry" });
    if (sniffImage(buf) !== input.mime) {
      return reply.code(415).send({ ok: false, error: "File content is not a JPEG, PNG or WebP image" });
    }
    const sha = createHash("sha256").update(buf).digest("hex");
    try {
      const url = bankQrPath(input.propertyId, sha);
      await withSqlTransaction(async (tx) => {
        await tx(`SELECT id FROM v2.properties WHERE id = $1::uuid FOR UPDATE`, [input.propertyId]);
        await tx(
          `INSERT INTO v2.property_bank_qrs (property_id, mime, byte_size, sha256, content, uploaded_by, updated_at)
           VALUES ($1::uuid, $2, $3, $4, $5, $6, now())
           ON CONFLICT (property_id) DO UPDATE SET mime = EXCLUDED.mime, byte_size = EXCLUDED.byte_size,
             sha256 = EXCLUDED.sha256, content = EXCLUDED.content, uploaded_by = EXCLUDED.uploaded_by, updated_at = now()`,
          [input.propertyId, input.mime, buf.length, sha, buf, claims.staffId ?? claims.sub],
        );
        await tx(`UPDATE v2.properties SET bank_qr_url = $2, updated_at = now() WHERE id = $1::uuid`, [input.propertyId, url]);
      });
      return { ok: true, bankQrUrl: url };
    } catch (err) {
      req.log.error({ err, propertyId: input.propertyId }, "[brand] bank QR upload failed");
      return reply.code(500).send({ ok: false, error: "Bank QR upload failed" });
    }
  });

  app.post("/v1/brand/bank-qr/remove", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const parsed = z.object({ propertyId: z.string().uuid() }).strict().safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ ok: false, error: "propertyId required" });
    const claims = staffClaims(req, reply, parsed.data.propertyId);
    if (!claims) return reply;
    try {
      await withSqlTransaction(async (tx) => {
        await tx(`SELECT id FROM v2.properties WHERE id = $1::uuid FOR UPDATE`, [parsed.data.propertyId]);
        await tx(`DELETE FROM v2.property_bank_qrs WHERE property_id = $1::uuid`, [parsed.data.propertyId]);
        await tx(
          `UPDATE v2.properties SET bank_qr_url = NULL, updated_at = now()
            WHERE id = $1::uuid AND bank_qr_url LIKE '/v1/brand/bank-qr/%'`,
          [parsed.data.propertyId],
        );
      });
      return { ok: true };
    } catch (err) {
      req.log.error({ err, propertyId: parsed.data.propertyId }, "[brand] bank QR remove failed");
      return reply.code(500).send({ ok: false, error: "Bank QR could not be removed" });
    }
  });

  app.get<{ Params: { propertyId: string } }>("/v1/brand/bank-qr/:propertyId", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const id = z.string().uuid().safeParse(req.params.propertyId);
    if (!id.success) return reply.code(400).send({ ok: false, error: "Valid property id required" });
    try {
      const rows = await queryParams<{ mime: string; content: Buffer }>(
        `SELECT mime, content FROM v2.property_bank_qrs WHERE property_id = $1::uuid`,
        [id.data],
      );
      if (!rows[0]) return reply.code(404).send({ ok: false, error: "No bank QR" });
      reply.header("Cache-Control", "public, max-age=86400");
      reply.header("Content-Disposition", "inline");
      return reply.type(rows[0].mime).send(Buffer.from(rows[0].content));
    } catch (err) {
      req.log.error({ err }, "[brand] bank QR read failed");
      return reply.code(500).send({ ok: false, error: "Bank QR could not load" });
    }
  });
}
