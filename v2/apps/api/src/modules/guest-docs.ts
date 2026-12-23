import { permission } from "@hos-v2/domain";
import { getDb, queryParams } from "@hos-v2/db";
import { z } from "zod";
import {
  CloudinaryError,
  GUEST_DOC_INCOMING_TRANSFORMATION,
  GUEST_DOC_THUMB_TRANSFORMATION,
  destroyAuthenticatedImage,
  readCloudinaryConfig,
  signedImageUrl,
  uploadAuthenticatedImage,
  type CloudinaryConfig,
} from "../platform/cloudinary.js";
import { assertPermission, assertProperty, idempotencyKeySchema } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";

/** ~3 MB decoded — the desk compresses to well under this before sending. */
const MAX_BASE64_CHARS = 4_000_000;

type PhotoRow = {
  id: string;
  booking_id: string;
  kind: "passport" | "sdf";
  public_id: string;
  asset_version: string;
  format: string;
  bytes: number;
  width: number | null;
  height: number | null;
  original_bytes: number | null;
  sdf_ref: string | null;
  created_by: string;
  created_at: string;
};

export type GuestDocPhotoDto = {
  id: string;
  stayId: string;
  kind: "passport" | "sdf";
  bytes: number;
  originalBytes: number | null;
  width: number | null;
  height: number | null;
  sdfRef: string | null;
  createdBy: string;
  createdAt: string;
  url: string;
  thumbUrl: string;
};

const ROW_COLUMNS = `id::text, booking_id::text, kind, public_id, asset_version::text, format, bytes, width, height,
  original_bytes, sdf_ref, created_by, created_at::text`;

function toDto(cfg: CloudinaryConfig, r: PhotoRow): GuestDocPhotoDto {
  const asset = { publicId: r.public_id, version: Number(r.asset_version), format: r.format };
  return {
    id: r.id,
    stayId: r.booking_id,
    kind: r.kind,
    bytes: r.bytes,
    originalBytes: r.original_bytes,
    width: r.width,
    height: r.height,
    sdfRef: r.sdf_ref,
    createdBy: r.created_by,
    createdAt: r.created_at,
    url: signedImageUrl(cfg, asset),
    thumbUrl: signedImageUrl(cfg, asset, GUEST_DOC_THUMB_TRANSFORMATION),
  };
}

const NOT_CONFIGURED = {
  ok: false as const,
  code: "NOT_CONFIGURED",
  error: "Cloudinary is not configured on the API (CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET)",
};

registerCommand("guestDocs.attachPhoto", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      stayId: z.string().uuid(),
      kind: z.enum(["passport", "sdf"]),
      mime: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]),
      dataBase64: z.string().min(16).max(MAX_BASE64_CHARS).regex(/^[A-Za-z0-9+/=\s]+$/),
      originalBytes: z.number().int().nonnegative().max(100_000_000).optional(),
      sdfRef: z.string().trim().max(80).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("guests", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.stayId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Stay not found for this property", code: "NOT_FOUND" };

  const db = getDb();
  if (!db) return { ok: false, error: "Database unavailable — photo not saved", code: "DB_UNAVAILABLE" };
  const cfg = readCloudinaryConfig();
  if (!cfg) return NOT_CONFIGURED;

  const findExisting = async () =>
    (
      await queryParams<PhotoRow>(
        `SELECT ${ROW_COLUMNS} FROM v2.guest_doc_photos
          WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [input.propertyId, input.idempotencyKey],
      )
    )[0];

  try {
    const prior = await findExisting();
    if (prior) return { ok: true, data: { photo: toDto(cfg, prior), idempotent: true } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[guestDocs.attachPhoto] idempotency lookup failed", { stayId: input.stayId, err: msg });
    return { ok: false, error: `GUEST_DOC_LOOKUP_FAILED: ${msg}`, code: "PERSIST" };
  }

  let uploaded;
  try {
    uploaded = await uploadAuthenticatedImage(cfg, {
      dataBase64: input.dataBase64.replace(/\s+/g, ""),
      mime: input.mime,
      folder: `hos-v2/${input.propertyId}/guest-docs/${input.stayId}`,
      transformation: GUEST_DOC_INCOMING_TRANSFORMATION,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[guestDocs.attachPhoto] upload failed", { stayId: input.stayId, err: msg });
    return {
      ok: false,
      error: msg,
      code: err instanceof CloudinaryError ? err.code : "UPLOAD_FAILED",
    };
  }

  const discardUpload = async (reason: string) => {
    try {
      await destroyAuthenticatedImage(cfg, uploaded.publicId);
    } catch (err) {
      console.error("[guestDocs.attachPhoto] orphan cleanup failed", {
        publicId: uploaded.publicId,
        reason,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  };

  let row: PhotoRow | undefined;
  try {
    row = (
      await queryParams<PhotoRow>(
        `INSERT INTO v2.guest_doc_photos
           (property_id, booking_id, kind, public_id, asset_version, format, bytes, width, height,
            original_bytes, sdf_ref, idempotency_key, created_by)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::uuid, $13)
         ON CONFLICT (property_id, idempotency_key) DO NOTHING
         RETURNING ${ROW_COLUMNS}`,
        [
          input.propertyId,
          input.stayId,
          input.kind,
          uploaded.publicId,
          uploaded.version,
          uploaded.format,
          uploaded.bytes,
          uploaded.width,
          uploaded.height,
          input.originalBytes ?? null,
          input.sdfRef || null,
          input.idempotencyKey,
          ctx.actor.staffId,
        ],
      )
    )[0];
    if (!row) {
      await discardUpload("idempotent race");
      const winner = await findExisting();
      if (!winner) {
        return { ok: false, error: "Photo save conflicted — retry", code: "CONFLICT" };
      }
      return { ok: true, data: { photo: toDto(cfg, winner), idempotent: true } };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[guestDocs.attachPhoto] persist failed", { stayId: input.stayId, err: msg });
    await discardUpload("persist failed");
    return { ok: false, error: `GUEST_DOC_SAVE_FAILED: ${msg}`, code: "PERSIST" };
  }

  ctx.audit({
    action: "guestDocs.attachPhoto",
    entityType: "booking",
    entityId: input.stayId,
    after: {
      photoId: row.id,
      kind: input.kind,
      bytes: row.bytes,
      originalBytes: row.original_bytes,
      sdfRef: row.sdf_ref,
    },
  });
  ctx.emit({
    type: "guest_doc.photo_attached",
    aggregateType: "booking",
    aggregateId: input.stayId,
    payload: { photoId: row.id, kind: input.kind },
  });
  return { ok: true, data: { photo: toDto(cfg, row), idempotent: false } };
});

registerCommand("guestDocs.listPhotos", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      stayIds: z.array(z.string().uuid()).min(1).max(60),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("guests", "read")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const db = getDb();
  if (!db) return { ok: false, error: "Database unavailable", code: "DB_UNAVAILABLE" };
  const cfg = readCloudinaryConfig();
  if (!cfg) return NOT_CONFIGURED;

  try {
    const rows = await queryParams<PhotoRow>(
      `SELECT ${ROW_COLUMNS} FROM v2.guest_doc_photos
        WHERE property_id = $1::uuid AND booking_id = ANY($2::uuid[])
        ORDER BY created_at DESC
        LIMIT 300`,
      [input.propertyId, input.stayIds],
    );
    return { ok: true, data: { photos: rows.map((r) => toDto(cfg, r)) } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[guestDocs.listPhotos] query failed", { err: msg });
    return { ok: false, error: `GUEST_DOC_LIST_FAILED: ${msg}`, code: "PERSIST" };
  }
});
