/**
 * Postgres → memory sync for one property's identity, profile and inventory.
 * The memory store is only hydrated at API boot, so a property commissioned
 * (or created) afterwards must be pulled per request — otherwise reads fall
 * back to the "Demo Hotel" placeholder from `ensureDemoProperty`.
 */
import { getDb, queryParams, type TxQueryFn } from "@hos-v2/db";
import { z } from "zod";
import { store, type RoomRow, type RoomTypeRow } from "./memory-store.js";

/** Same-origin path of a logo uploaded through POST /v1/brand/logo. */
export const UPLOADED_LOGO_PATH = /^\/v1\/brand\/logo\/[0-9a-f-]{36}(\?v=[0-9a-f]{8})?$/;
export const UPLOADED_BANK_QR_PATH = /^\/v1\/brand\/bank-qr\/[0-9a-f-]{36}(\?v=[0-9a-f]{8})?$/;

export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

const optText = (max: number) => z.string().trim().max(max);

export const propertyProfilePatchSchema = z
  .object({
    tpn: optText(32),
    gstTpn: optText(32),
    tradeLicense: optText(64),
    dzongkhag: optText(64),
    address: optText(300),
    phone: optText(64),
    email: z.union([z.literal(""), z.string().trim().email().max(160)]),
    logoUrl: z.union([
      z.literal(""),
      z.string().trim().url().max(500),
      z.string().regex(UPLOADED_LOGO_PATH, "Logo must be an https:// link or an uploaded logo"),
    ]),
    invoiceFooter: optText(500),
    bankName: optText(120),
    bankAccount: optText(64),
    bankQrUrl: z.union([
      z.literal(""),
      z.string().trim().url().max(500),
      z.string().regex(UPLOADED_BANK_QR_PATH, "Bank QR must be an https:// link or an uploaded QR"),
    ]),
    mbobAccount: optText(64),
    dotStars: z.number().int().min(1).max(5).nullable(),
  })
  .partial();

export type PropertyProfilePatch = z.infer<typeof propertyProfilePatchSchema>;

const PROFILE_COLUMNS: Record<keyof PropertyProfilePatch, string> = {
  tpn: "tpn",
  gstTpn: "gst_tpn",
  tradeLicense: "trade_license",
  dzongkhag: "dzongkhag",
  address: "address",
  phone: "phone",
  email: "email",
  logoUrl: "logo_url",
  invoiceFooter: "invoice_footer",
  bankName: "bank_name",
  bankAccount: "bank_account",
  bankQrUrl: "bank_qr_url",
  mbobAccount: "mbob_account",
  dotStars: "dot_stars",
};

/** Write only the supplied profile keys; empty strings clear to NULL. */
export async function updatePropertyProfile(
  run: TxQueryFn,
  propertyId: string,
  patch: PropertyProfilePatch,
): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [propertyId];
  for (const key of Object.keys(PROFILE_COLUMNS) as (keyof PropertyProfilePatch)[]) {
    if (!(key in patch)) continue;
    const value = patch[key];
    if (value === undefined) continue;
    params.push(typeof value === "string" ? value.trim() || null : value);
    sets.push(`${PROFILE_COLUMNS[key]} = $${params.length}`);
  }
  if (sets.length === 0) return;
  await run(
    `UPDATE v2.properties SET ${sets.join(", ")}, updated_at = now() WHERE id = $1::uuid`,
    params,
  );
}

export type PropertyProfile = {
  tpn: string;
  gstTpn: string;
  tradeLicense: string;
  dzongkhag: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
  invoiceFooter: string;
  bankName: string;
  bankAccount: string;
  bankQrUrl: string;
  invoiceDesign: unknown;
  mbobAccount: string;
  dotStars: number | null;
  checkInTime: string;
  checkOutTime: string;
};

type PropertyDbRow = {
  id: string;
  slug: string;
  name: string;
  sc_rate: string;
  gst_rate: string;
  gst_enabled: boolean;
  current_business_date: string;
  tpn: string | null;
  gst_tpn: string | null;
  trade_license: string | null;
  dzongkhag: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  logo_url: string | null;
  invoice_footer: string | null;
  bank_name: string | null;
  bank_account: string | null;
  bank_qr_url: string | null;
  invoice_design: unknown;
  mbob_account: string | null;
  dot_stars: number | null;
  check_in_time: string | null;
  check_out_time: string | null;
};

function profileFromRow(r: PropertyDbRow): PropertyProfile {
  return {
    tpn: r.tpn ?? "",
    gstTpn: r.gst_tpn ?? "",
    tradeLicense: r.trade_license ?? "",
    dzongkhag: r.dzongkhag ?? "",
    address: r.address ?? "",
    phone: r.phone ?? "",
    email: r.email ?? "",
    logoUrl: r.logo_url ?? "",
    invoiceFooter: r.invoice_footer ?? "",
    bankName: r.bank_name ?? "",
    bankAccount: r.bank_account ?? "",
    bankQrUrl: r.bank_qr_url ?? "",
    invoiceDesign: r.invoice_design ?? null,
    mbobAccount: r.mbob_account ?? "",
    dotStars: r.dot_stars ?? null,
    checkInTime: r.check_in_time ?? "14:00",
    checkOutTime: r.check_out_time ?? "12:00",
  };
}

export type PropertySyncResult = {
  profile: PropertyProfile;
  roomTypes: RoomTypeRow[];
  rooms: RoomRow[];
};

/**
 * Pull property + room types + rooms from Postgres and merge into memory.
 * DB is the source of truth for which property owns an id: memory rows that
 * claim this property's ids under another property (legacy fixed seed UUIDs)
 * are dropped, and rows of this property that no longer exist in DB are removed.
 * Existing memory rows keep their live fields (e.g. hk_status) — only missing
 * rows are added.
 */
export async function syncPropertyFromDb(propertyId: string): Promise<PropertySyncResult | null> {
  if (!getDb()) return null;
  const loadProps = async (): Promise<PropertyDbRow[]> => {
    try {
      return await queryParams<PropertyDbRow>(
        `SELECT id::text, slug, name, sc_rate::text, gst_rate::text, gst_enabled,
                current_business_date::text,
                tpn, gst_tpn, trade_license, dzongkhag, address, phone, email, logo_url, invoice_footer,
                bank_name, bank_account, bank_qr_url, invoice_design, mbob_account, dot_stars, check_in_time, check_out_time
           FROM v2.properties WHERE id = $1::uuid`,
        [propertyId],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/gst_tpn|bank_qr_url|invoice_design/i.test(msg)) throw err;
      const fallback = await queryParams<Omit<PropertyDbRow, "gst_tpn" | "bank_qr_url" | "invoice_design">>(
        `SELECT id::text, slug, name, sc_rate::text, gst_rate::text, gst_enabled,
                current_business_date::text,
                tpn, trade_license, dzongkhag, address, phone, email, logo_url, invoice_footer,
                bank_name, bank_account, mbob_account, dot_stars, check_in_time, check_out_time
           FROM v2.properties WHERE id = $1::uuid`,
        [propertyId],
      );
      return fallback.map((row) => ({ ...row, gst_tpn: null, bank_qr_url: null, invoice_design: null }));
    }
  };
  const [props, types, rooms] = await Promise.all([
    loadProps(),
    queryParams<{ id: string; code: string; name: string; base_occupancy: number }>(
      `SELECT id::text, code, name, base_occupancy
         FROM v2.room_types WHERE property_id = $1::uuid ORDER BY code`,
      [propertyId],
    ),
    queryParams<{ id: string; room_type_id: string; number: string; floor: string | null; hk_status: string }>(
      `SELECT id::text, room_type_id::text, number, floor, hk_status
         FROM v2.rooms WHERE property_id = $1::uuid ORDER BY number`,
      [propertyId],
    ),
  ]);
  const p = props[0];
  if (!p) return null;

  const existing = store.properties.get(propertyId);
  const profile = profileFromRow(p);
  store.properties.set(propertyId, {
    id: p.id,
    name: p.name,
    slug: p.slug,
    scRate: Number(p.sc_rate),
    gstRate: Number(p.gst_rate),
    gstEnabled: p.gst_enabled,
    currentBusinessDate: existing?.currentBusinessDate ?? p.current_business_date,
    checkInTime: profile.checkInTime,
    checkOutTime: profile.checkOutTime,
    bookingSeq: existing?.bookingSeq ?? 10_000,
  });

  const dbTypes: RoomTypeRow[] = types.map((t) => ({
    id: t.id,
    propertyId,
    code: t.code,
    name: t.name,
    baseOccupancy: t.base_occupancy,
  }));
  const dbRooms: RoomRow[] = rooms.map((r) => ({
    id: r.id,
    propertyId,
    roomTypeId: r.room_type_id,
    number: r.number,
    floor: r.floor,
    hkStatus: r.hk_status,
  }));
  const typeIds = new Set(dbTypes.map((t) => t.id));
  const roomIds = new Set(dbRooms.map((r) => r.id));

  store.roomTypes = store.roomTypes.filter((t) =>
    t.propertyId === propertyId ? typeIds.has(t.id) : !typeIds.has(t.id),
  );
  for (const t of dbTypes) {
    const mem = store.roomTypes.find((x) => x.id === t.id);
    if (mem) Object.assign(mem, { code: t.code, name: t.name, baseOccupancy: t.baseOccupancy });
    else store.roomTypes.push(t);
  }
  store.rooms = store.rooms.filter((r) =>
    r.propertyId === propertyId ? roomIds.has(r.id) : !roomIds.has(r.id),
  );
  for (const r of dbRooms) {
    const mem = store.rooms.find((x) => x.id === r.id);
    if (mem) Object.assign(mem, { roomTypeId: r.roomTypeId, number: r.number, floor: r.floor });
    else store.rooms.push(r);
  }

  return {
    profile,
    roomTypes: store.roomTypes.filter((t) => t.propertyId === propertyId),
    rooms: store.rooms.filter((r) => r.propertyId === propertyId),
  };
}
