/**
 * Room type photo library (per hotel). Rate sheets, agent packs and the public site read these.
 *
 *   GET  /v1/room-photos?propertyId=          list (hotel staff)
 *   POST /v1/room-photos                      upload one image (settings:write)
 *   POST /v1/room-photos/:id/archive          remove from the library (settings:write)
 *   POST /v1/room-photos/:id/cover            make the room type's cover photo (settings:write)
 *   GET  /v1/room-photos/file/:id             image bytes — public so shared rate sheets render
 */
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import {
  ROOM_PHOTO_CATEGORIES,
  ROOM_PHOTO_MAX_PER_CATEGORY,
  normalizeActorRole,
  permission,
  roleAllows,
  type RoomPhotoCategory,
} from "@hos-v2/domain";
import { idempotencyKeySchema } from "../platform/command.js";
import { bearerToken, verifyDeskToken, type DeskTokenClaims } from "../platform/desk-token.js";

const MAX_BYTES = 3 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class RoomPhotoError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly httpStatus = 400,
  ) {
    super(message);
  }
}

const uploadSchema = z
  .object({
    propertyId: z.string().uuid(),
    roomTypeId: z.string().uuid(),
    category: z.enum(ROOM_PHOTO_CATEGORIES),
    caption: z.string().trim().max(120).optional(),
    mime: z.enum(["image/jpeg", "image/png", "image/webp"]),
    dataBase64: z.string().min(16),
    width: z.number().int().positive().max(20_000).optional(),
    height: z.number().int().positive().max(20_000).optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

const propertyBody = z.object({ propertyId: z.string().uuid() }).strict();
const listQuery = z.object({ propertyId: z.string().uuid() });

type PhotoRow = {
  id: string;
  room_type_id: string;
  type_code: string;
  type_name: string;
  category: RoomPhotoCategory;
  caption: string | null;
  is_cover: boolean;
  width: number | null;
  height: number | null;
  byte_size: number;
  created_at: string;
};

export type RoomPhotoDto = {
  id: string;
  roomTypeId: string;
  typeCode: string;
  typeName: string;
  category: RoomPhotoCategory;
  caption: string | null;
  isCover: boolean;
  width: number | null;
  height: number | null;
  bytes: number;
  createdAt: string;
};

const SELECT_PHOTO = `
  SELECT ph.id::text, ph.room_type_id::text, rt.code AS type_code, rt.name AS type_name,
         ph.category, ph.caption, ph.is_cover, ph.width, ph.height, ph.byte_size, ph.created_at::text
  FROM v2.room_type_photos ph
  JOIN v2.room_types rt ON rt.id = ph.room_type_id`;

function toDto(r: PhotoRow): RoomPhotoDto {
  return {
    id: r.id,
    roomTypeId: r.room_type_id,
    typeCode: r.type_code,
    typeName: r.type_name,
    category: r.category,
    caption: r.caption,
    isCover: r.is_cover,
    width: r.width,
    height: r.height,
    bytes: r.byte_size,
    createdAt: r.created_at,
  };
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

function dbReady(reply: FastifyReply): boolean {
  if (!requireDb().ok) {
    void reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    return false;
  }
  return true;
}

/** Hotel staff session for the property named in the request — never portal or platform sessions. */
function hotelClaims(req: FastifyRequest, reply: FastifyReply, propertyId: string): DeskTokenClaims | null {
  const claims = verifyDeskToken(bearerToken(req.headers.authorization));
  if (!claims || (claims.role !== "staff" && claims.role !== "owner")) {
    void reply.code(403).send({ ok: false, error: "Hotel staff session required" });
    return null;
  }
  if (claims.propertyId !== propertyId) {
    void reply.code(403).send({ ok: false, error: "Property does not match active session" });
    return null;
  }
  return claims;
}

function canEdit(claims: DeskTokenClaims): boolean {
  return roleAllows(normalizeActorRole(claims.deskRole ?? claims.role), permission("settings", "write"));
}

function actorLabel(claims: DeskTokenClaims): string {
  return claims.staffId ?? claims.sub;
}

function sendError(reply: FastifyReply, err: unknown, log: FastifyRequest["log"], context: string) {
  if (err instanceof RoomPhotoError) {
    return reply.code(err.httpStatus).send({ ok: false, error: err.message, code: err.code });
  }
  if (err instanceof z.ZodError) {
    return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid request", code: "VALIDATION" });
  }
  log.error({ err }, context);
  return reply.code(500).send({ ok: false, error: "Room photo request failed", code: "INTERNAL" });
}

async function audit(
  tx: TxQueryFn,
  claims: DeskTokenClaims,
  action: string,
  photoId: string,
  after: Record<string, unknown>,
): Promise<void> {
  const staffUuid = claims.staffId && UUID_RE.test(claims.staffId) ? claims.staffId : null;
  await tx(
    `INSERT INTO v2.audit_log (property_id, actor_staff_id, actor_role, action, entity_type, entity_id, after)
     VALUES ($1::uuid, $2::uuid, $3, $4, 'room_type_photo', $5::uuid, $6::jsonb)`,
    [claims.propertyId, staffUuid, claims.deskRole ?? claims.role, action, photoId, JSON.stringify(after)],
  );
}

async function storePhoto(claims: DeskTokenClaims, input: z.infer<typeof uploadSchema>): Promise<{ photo: RoomPhotoDto; deduped: boolean }> {
  const buf = Buffer.from(input.dataBase64.replace(/^data:[^;]+;base64,/, ""), "base64");
  if (buf.length === 0) throw new RoomPhotoError("Empty file", "VALIDATION");
  if (buf.length > MAX_BYTES) throw new RoomPhotoError("Photo is larger than 3 MB — resize and retry", "FILE_TOO_LARGE", 413);
  if (sniffImage(buf) !== input.mime) throw new RoomPhotoError("File content is not a JPEG, PNG or WebP image", "FILE_TYPE", 415);
  const sha = createHash("sha256").update(buf).digest("hex");

  return withSqlTransaction(async (tx) => {
    const replay = await tx<PhotoRow>(
      `${SELECT_PHOTO} WHERE ph.property_id = $1::uuid AND ph.idempotency_key = $2::uuid`,
      [input.propertyId, input.idempotencyKey],
    );
    if (replay[0]) return { photo: toDto(replay[0]), deduped: true };

    const type = await tx<{ id: string }>(
      `SELECT id::text FROM v2.room_types WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
      [input.roomTypeId, input.propertyId],
    );
    if (!type[0]) throw new RoomPhotoError("Room type not found at this hotel", "NOT_FOUND", 404);

    const same = await tx<PhotoRow>(
      `${SELECT_PHOTO} WHERE ph.room_type_id = $1::uuid AND ph.category = $2 AND ph.sha256 = $3 AND ph.archived_at IS NULL`,
      [input.roomTypeId, input.category, sha],
    );
    if (same[0]) return { photo: toDto(same[0]), deduped: true };

    const count = await tx<{ n: number }>(
      `SELECT count(*)::int AS n FROM v2.room_type_photos
       WHERE room_type_id = $1::uuid AND category = $2 AND archived_at IS NULL`,
      [input.roomTypeId, input.category],
    );
    if ((count[0]?.n ?? 0) >= ROOM_PHOTO_MAX_PER_CATEGORY) {
      throw new RoomPhotoError(
        `This category already has ${ROOM_PHOTO_MAX_PER_CATEGORY} photos — remove one first`,
        "LIMIT",
        409,
      );
    }
    const hasCover = await tx<{ ok: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM v2.room_type_photos
                      WHERE room_type_id = $1::uuid AND is_cover AND archived_at IS NULL) AS ok`,
      [input.roomTypeId],
    );
    const ins = await tx<{ id: string }>(
      `INSERT INTO v2.room_type_photos
         (property_id, room_type_id, category, caption, is_cover, mime, byte_size, width, height,
          sha256, content, uploaded_by, idempotency_key)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::uuid)
       RETURNING id::text`,
      [
        input.propertyId,
        input.roomTypeId,
        input.category,
        input.caption?.trim() || null,
        !hasCover[0]?.ok,
        input.mime,
        buf.length,
        input.width ?? null,
        input.height ?? null,
        sha,
        buf,
        actorLabel(claims),
        input.idempotencyKey,
      ],
    );
    const id = ins[0]?.id;
    if (!id) throw new RoomPhotoError("Photo store failed", "INTERNAL", 500);
    await audit(tx, claims, "room_photo.uploaded", id, {
      roomTypeId: input.roomTypeId,
      category: input.category,
      bytes: buf.length,
    });
    const row = await tx<PhotoRow>(`${SELECT_PHOTO} WHERE ph.id = $1::uuid`, [id]);
    if (!row[0]) throw new RoomPhotoError("Photo store failed", "INTERNAL", 500);
    return { photo: toDto(row[0]), deduped: false };
  });
}

async function lockPhoto(
  tx: TxQueryFn,
  id: string,
  propertyId: string,
): Promise<{ id: string; room_type_id: string; is_cover: boolean }> {
  const rows = await tx<{ id: string; room_type_id: string; is_cover: boolean }>(
    `SELECT id::text, room_type_id::text, is_cover FROM v2.room_type_photos
     WHERE id = $1::uuid AND property_id = $2::uuid AND archived_at IS NULL
     FOR UPDATE`,
    [id, propertyId],
  );
  if (!rows[0]) throw new RoomPhotoError("Photo not found", "NOT_FOUND", 404);
  return rows[0];
}

export async function registerRoomPhotoRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/room-photos", async (req, reply) => {
    if (!dbReady(reply)) return reply;
    try {
      const q = listQuery.parse(req.query ?? {});
      if (!hotelClaims(req, reply, q.propertyId)) return reply;
      const rows = await queryParams<PhotoRow>(
        `${SELECT_PHOTO}
         WHERE ph.property_id = $1::uuid AND ph.archived_at IS NULL
         ORDER BY rt.code, ph.created_at`,
        [q.propertyId],
      );
      return { ok: true, photos: rows.map(toDto) };
    } catch (err) {
      return sendError(reply, err, req.log, "room-photos list failed");
    }
  });

  app.post("/v1/room-photos", { bodyLimit: 6 * 1024 * 1024 }, async (req, reply) => {
    if (!dbReady(reply)) return reply;
    try {
      const input = uploadSchema.parse(req.body ?? {});
      const claims = hotelClaims(req, reply, input.propertyId);
      if (!claims) return reply;
      if (!canEdit(claims)) return reply.code(403).send({ ok: false, error: "Forbidden: settings" });
      const stored = await storePhoto(claims, input);
      return { ok: true, photo: stored.photo, deduped: stored.deduped };
    } catch (err) {
      return sendError(reply, err, req.log, "room-photos upload failed");
    }
  });

  app.post<{ Params: { id: string } }>("/v1/room-photos/:id/archive", async (req, reply) => {
    if (!dbReady(reply)) return reply;
    try {
      const id = z.string().uuid().parse(req.params.id);
      const body = propertyBody.parse(req.body ?? {});
      const claims = hotelClaims(req, reply, body.propertyId);
      if (!claims) return reply;
      if (!canEdit(claims)) return reply.code(403).send({ ok: false, error: "Forbidden: settings" });
      const nextCoverId = await withSqlTransaction(async (tx) => {
        const photo = await lockPhoto(tx, id, body.propertyId);
        await tx(
          `UPDATE v2.room_type_photos SET archived_at = now(), archived_by = $2, is_cover = false WHERE id = $1::uuid`,
          [photo.id, actorLabel(claims)],
        );
        let promoted: string | null = null;
        if (photo.is_cover) {
          const next = await tx<{ id: string }>(
            `UPDATE v2.room_type_photos SET is_cover = true
             WHERE id = (
               SELECT id FROM v2.room_type_photos
               WHERE room_type_id = $1::uuid AND archived_at IS NULL
               ORDER BY array_position(ARRAY['room','bed','amenities','wash_basin','toilet','shower','view'], category), created_at
               LIMIT 1
             )
             RETURNING id::text`,
            [photo.room_type_id],
          );
          promoted = next[0]?.id ?? null;
        }
        await audit(tx, claims, "room_photo.archived", photo.id, { promotedCover: promoted });
        return promoted;
      });
      return { ok: true, nextCoverId };
    } catch (err) {
      return sendError(reply, err, req.log, "room-photos archive failed");
    }
  });

  app.post<{ Params: { id: string } }>("/v1/room-photos/:id/cover", async (req, reply) => {
    if (!dbReady(reply)) return reply;
    try {
      const id = z.string().uuid().parse(req.params.id);
      const body = propertyBody.parse(req.body ?? {});
      const claims = hotelClaims(req, reply, body.propertyId);
      if (!claims) return reply;
      if (!canEdit(claims)) return reply.code(403).send({ ok: false, error: "Forbidden: settings" });
      await withSqlTransaction(async (tx) => {
        const photo = await lockPhoto(tx, id, body.propertyId);
        if (photo.is_cover) return;
        await tx(
          `SELECT id FROM v2.room_types WHERE id = $1::uuid FOR UPDATE`,
          [photo.room_type_id],
        );
        await tx(
          `UPDATE v2.room_type_photos SET is_cover = false
           WHERE room_type_id = $1::uuid AND is_cover AND archived_at IS NULL`,
          [photo.room_type_id],
        );
        await tx(`UPDATE v2.room_type_photos SET is_cover = true WHERE id = $1::uuid`, [photo.id]);
        await audit(tx, claims, "room_photo.cover", photo.id, { roomTypeId: photo.room_type_id });
      });
      return { ok: true };
    } catch (err) {
      return sendError(reply, err, req.log, "room-photos cover failed");
    }
  });

  app.get<{ Params: { id: string } }>("/v1/room-photos/file/:id", async (req, reply) => {
    if (!dbReady(reply)) return reply;
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) return reply.code(400).send({ ok: false, error: "Valid photo id required" });
    try {
      const rows = await queryParams<{ mime: string; content: Buffer }>(
        `SELECT mime, content FROM v2.room_type_photos WHERE id = $1::uuid AND archived_at IS NULL`,
        [id.data],
      );
      if (!rows[0]) return reply.code(404).send({ ok: false, error: "Photo not found" });
      reply.header("Cache-Control", "public, max-age=86400");
      reply.header("Content-Disposition", "inline");
      reply.header("X-Content-Type-Options", "nosniff");
      return reply.type(rows[0].mime).send(Buffer.from(rows[0].content));
    } catch (err) {
      return sendError(reply, err, req.log, "room-photos file failed");
    }
  });
}
