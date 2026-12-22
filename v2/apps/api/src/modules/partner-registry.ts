/**
 * National partner registry — agents, guides, drivers, vehicles shared by every tenant hotel.
 *
 * Hotels (desk session, property-scoped):
 *   GET  /v1/registry/search            browse national profiles + this hotel's link
 *   GET  /v1/registry/profile/:id       full profile (no internal notes)
 *   POST /v1/registry/files             upload evidence for a profile this hotel submitted/uses
 *   GET  /v1/registry/files/:id         stream evidence (auth only)
 *   cmd  registry.submit / registry.adopt
 *
 * Innora superadmin (platform_staff login, role super_admin):
 *   POST /v1/auth/platform/login
 *   GET  /v1/superadmin/registry/queue | /profile/:id
 *   POST /v1/superadmin/registry/profile/:id/update | /action | /v1/superadmin/registry/create
 */
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import {
  AGENT_MARKETS,
  REGISTRY_KINDS,
  REGISTRY_STATUSES,
  VEHICLE_TYPES,
  findRegistryDuplicates,
  normalizeActorRole,
  normalizeRegistryCode,
  normalizeRegistryEmail,
  normalizeRegistryName,
  normalizeRegistryPhone,
  permission,
  registryBadge,
  registryBookable,
  registryTransition,
  registryVerifyReadiness,
  roleAllows,
  validateRegistrySubmission,
  type DuplicateMatch,
  type RegistryExisting,
  type RegistryKind,
  type RegistryStatus,
} from "@hos-v2/domain";
import type { Actor, CommandResult } from "../platform/command.js";
import { idempotencyKeySchema } from "../platform/command.js";
import { bearerToken, issueDeskToken, verifyDeskToken, type DeskTokenClaims } from "../platform/desk-token.js";
import { gotrueSignInWithPassword } from "../platform/gotrue.js";
import { registerCommand } from "./registry.js";

/** Platform sessions are not tied to a hotel; tenant-scoped checks always fail against this id. */
export const PLATFORM_SCOPE_PROPERTY_ID = "00000000-0000-0000-0000-000000000000";
const MAX_FILE_BYTES = 3 * 1024 * 1024;

const PROFILE_COLUMNS = `
  p.id::text, p.kind, p.display_name, p.legal_name, p.license_no, p.license_expiry::text,
  p.plate, p.vehicle_type, p.seats, p.model, p.rsta_expiry::text, p.insurance_expiry::text,
  p.linked_driver_id::text, p.phone, p.email, p.website, p.address, p.contact_person, p.market,
  p.dzongkhag, p.languages, p.gender, p.bio, p.status, p.status_reason, p.source,
  p.submitted_by_property_id::text, p.submitted_by, p.verified_at::text, p.verified_by,
  p.merged_into_id::text, p.photo_file_id::text, p.internal_notes,
  p.created_at::text, p.updated_at::text`;

type ProfileRow = {
  id: string;
  kind: RegistryKind;
  display_name: string;
  legal_name: string | null;
  license_no: string | null;
  license_expiry: string | null;
  plate: string | null;
  vehicle_type: string | null;
  seats: number | null;
  model: string | null;
  rsta_expiry: string | null;
  insurance_expiry: string | null;
  linked_driver_id: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  contact_person: string | null;
  market: string | null;
  dzongkhag: string | null;
  languages: string[] | null;
  gender: string | null;
  bio: string | null;
  status: RegistryStatus;
  status_reason: string | null;
  source: string;
  submitted_by_property_id: string | null;
  submitted_by: string | null;
  verified_at: string | null;
  verified_by: string | null;
  merged_into_id: string | null;
  photo_file_id: string | null;
  internal_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type RegistryProfileDto = {
  id: string;
  kind: RegistryKind;
  displayName: string;
  legalName: string | null;
  licenseNo: string | null;
  licenseExpiry: string | null;
  plate: string | null;
  vehicleType: string | null;
  seats: number | null;
  model: string | null;
  rstaExpiry: string | null;
  insuranceExpiry: string | null;
  linkedDriverId: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  contactPerson: string | null;
  market: string | null;
  dzongkhag: string | null;
  languages: string[];
  gender: string | null;
  bio: string | null;
  status: RegistryStatus;
  statusReason: string | null;
  badge: ReturnType<typeof registryBadge>;
  bookable: boolean;
  source: string;
  submittedByPropertyId: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  mergedIntoId: string | null;
  photoFileId: string | null;
  internalNotes?: string | null;
  createdAt: string;
  updatedAt: string;
};

function toDto(r: ProfileRow, opts: { internal: boolean }): RegistryProfileDto {
  const dto: RegistryProfileDto = {
    id: r.id,
    kind: r.kind,
    displayName: r.display_name,
    legalName: r.legal_name,
    licenseNo: r.license_no,
    licenseExpiry: r.license_expiry,
    plate: r.plate,
    vehicleType: r.vehicle_type,
    seats: r.seats,
    model: r.model,
    rstaExpiry: r.rsta_expiry,
    insuranceExpiry: r.insurance_expiry,
    linkedDriverId: r.linked_driver_id,
    phone: r.phone,
    email: r.email,
    website: r.website,
    address: r.address,
    contactPerson: r.contact_person,
    market: r.market,
    dzongkhag: r.dzongkhag,
    languages: Array.isArray(r.languages) ? r.languages : [],
    gender: r.gender,
    bio: r.bio,
    status: r.status,
    statusReason: r.status_reason,
    badge: registryBadge(r.status),
    bookable: registryBookable(r.status),
    source: r.source,
    submittedByPropertyId: r.submitted_by_property_id,
    verifiedAt: r.verified_at,
    verifiedBy: opts.internal ? r.verified_by : r.verified_by ? "Innora" : null,
    mergedIntoId: r.merged_into_id,
    photoFileId: r.photo_file_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
  if (opts.internal) dto.internalNotes = r.internal_notes;
  return dto;
}

// ── Input schemas ──────────────────────────────────────────────────────────

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v.length ? v : null))
    .nullable()
    .optional();

const profileFields = {
  displayName: z.string().trim().min(2).max(160),
  legalName: optText(200),
  licenseNo: optText(64),
  licenseExpiry: ymd.nullable().optional(),
  plate: optText(32),
  vehicleType: z.enum(VEHICLE_TYPES).nullable().optional(),
  seats: z.number().int().min(1).max(80).nullable().optional(),
  model: optText(80),
  rstaExpiry: ymd.nullable().optional(),
  insuranceExpiry: ymd.nullable().optional(),
  linkedDriverId: z.string().uuid().nullable().optional(),
  phone: optText(80),
  email: optText(160),
  website: optText(240),
  address: optText(400),
  contactPerson: optText(120),
  market: z.enum(AGENT_MARKETS).nullable().optional(),
  dzongkhag: optText(60),
  languages: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  gender: optText(20),
  bio: optText(1200),
};

const submitSchema = z
  .object({
    propertyId: z.string().uuid(),
    kind: z.enum(REGISTRY_KINDS),
    ...profileFields,
    /** Create even when weak (phone/name) matches exist — desk confirmed it is a different partner. */
    force: z.boolean().default(false),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

const adoptSchema = z
  .object({
    propertyId: z.string().uuid(),
    profileId: z.string().uuid(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

const updateSchema = z
  .object({
    ...Object.fromEntries(
      Object.entries(profileFields).map(([k, v]) => [k, (v as z.ZodTypeAny).optional()]),
    ),
    internalNotes: optText(2000),
  })
  .strict();

const actionSchema = z
  .object({
    action: z.enum(["verify", "reject", "suspend", "reinstate", "merge"]),
    reason: z.string().trim().max(500).optional(),
    mergeIntoId: z.string().uuid().optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

const createSchema = z
  .object({ kind: z.enum(REGISTRY_KINDS), ...profileFields, internalNotes: optText(2000) })
  .strict();

const fileSchema = z
  .object({
    profileId: z.string().uuid(),
    docKind: z.enum(["photo", "license", "rsta", "insurance", "permit", "other"]),
    mime: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
    dataBase64: z.string().min(16),
  })
  .strict();

const searchQuery = z.object({
  propertyId: z.string().uuid(),
  kind: z.enum(REGISTRY_KINDS).optional(),
  q: z.string().trim().max(120).optional(),
  verifiedOnly: z.enum(["1", "0"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(60),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

const queueQuery = z.object({
  status: z.enum(REGISTRY_STATUSES).optional(),
  kind: z.enum(REGISTRY_KINDS).optional(),
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

// ── Shared helpers ─────────────────────────────────────────────────────────

class RegistryError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly httpStatus = 400,
  ) {
    super(message);
  }
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

function dbReady(reply: FastifyReply): boolean {
  const gate = requireDb();
  if (!gate.ok) {
    void reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    return false;
  }
  return true;
}

function deskClaims(req: FastifyRequest): DeskTokenClaims | null {
  return verifyDeskToken(bearerToken(req.headers.authorization));
}

/** Hotel staff session (PIN-unlocked staff or org owner) — never portal agents/guides/drivers. */
function hotelClaims(req: FastifyRequest, reply: FastifyReply): DeskTokenClaims | null {
  const claims = deskClaims(req);
  if (!claims || (claims.role !== "staff" && claims.role !== "owner")) {
    void reply.code(403).send({ ok: false, error: "Hotel staff session required" });
    return null;
  }
  return claims;
}

function canWriteRegistry(role: string): boolean {
  const r = normalizeActorRole(role);
  return (
    roleAllows(r, permission("reservations", "write")) || roleAllows(r, permission("agents", "write"))
  );
}

type PlatformStaff = { id: string; email: string; display_name: string };

async function superadmin(req: FastifyRequest, reply: FastifyReply): Promise<PlatformStaff | null> {
  const claims = deskClaims(req);
  if (!claims || claims.role !== "super_admin") {
    void reply.code(403).send({ ok: false, error: "SuperAdmin role required" });
    return null;
  }
  if (!dbReady(reply)) return null;
  const rows = await queryParams<PlatformStaff>(
    `SELECT id::text, email, display_name FROM v2.platform_staff
     WHERE id = $1::uuid AND active AND role = 'super_admin'`,
    [claims.sub],
  );
  if (!rows[0]) {
    void reply.code(403).send({ ok: false, error: "Platform staff account inactive" });
    return null;
  }
  return rows[0];
}

async function loadProfileTx(tx: TxQueryFn, id: string, lock: boolean): Promise<ProfileRow | null> {
  const rows = await tx<ProfileRow>(
    `SELECT ${PROFILE_COLUMNS} FROM v2.registry_profiles p WHERE p.id = $1::uuid${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  return rows[0] ?? null;
}

async function duplicateCandidates(
  run: TxQueryFn,
  c: { kind: RegistryKind; displayName: string; licenseNo?: string | null; plate?: string | null; phone?: string | null; email?: string | null },
  excludeId?: string,
): Promise<DuplicateMatch[]> {
  const rows = await run<{
    id: string;
    kind: RegistryKind;
    status: RegistryStatus;
    display_name: string;
    license_no: string | null;
    plate: string | null;
    phone: string | null;
    email: string | null;
  }>(
    `SELECT id::text, kind, status, display_name, license_no, plate, phone, email
     FROM v2.registry_profiles
     WHERE kind = $1 AND status <> 'merged' AND ($7::uuid IS NULL OR id <> $7::uuid)
       AND (
         ($2 <> '' AND v2.registry_code_key(license_no) = $2)
         OR ($3 <> '' AND v2.registry_code_key(plate) = $3)
         OR ($4 <> '' AND lower(email) = $4)
         OR ($5 <> '' AND v2.registry_phone_key(phone) = $5)
         OR v2.registry_name_key(display_name) = $6
       )
     LIMIT 25`,
    [
      c.kind,
      normalizeRegistryCode(c.licenseNo),
      c.kind === "vehicle" ? normalizeRegistryCode(c.plate) : "",
      normalizeRegistryEmail(c.email),
      normalizeRegistryPhone(c.phone),
      normalizeRegistryName(c.displayName),
      excludeId ?? null,
    ],
  );
  const existing: RegistryExisting[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    displayName: r.display_name,
    licenseNo: r.license_no,
    plate: r.plate,
    phone: r.phone,
    email: r.email,
  }));
  return findRegistryDuplicates(c, existing);
}

async function logEvent(
  tx: TxQueryFn,
  e: {
    profileId: string;
    action: string;
    actor: string;
    actorRole: string;
    propertyId?: string | null;
    payload?: Record<string, unknown>;
    idempotencyKey?: string | null;
  },
): Promise<void> {
  await tx(
    `INSERT INTO v2.registry_events (profile_id, action, actor, actor_role, property_id, payload, idempotency_key)
     VALUES ($1::uuid, $2, $3, $4, $5::uuid, $6::jsonb, $7::uuid)`,
    [
      e.profileId,
      e.action,
      e.actor,
      e.actorRole,
      e.propertyId ?? null,
      JSON.stringify(e.payload ?? {}),
      e.idempotencyKey ?? null,
    ],
  );
}

async function replayedProfileId(tx: TxQueryFn, idempotencyKey: string): Promise<string | null> {
  const rows = await tx<{ profile_id: string }>(
    `SELECT profile_id::text FROM v2.registry_events WHERE idempotency_key = $1::uuid`,
    [idempotencyKey],
  );
  return rows[0]?.profile_id ?? null;
}

/**
 * Link a national profile to this hotel's commercial row (agent / guide / fleet vehicle).
 * Reuses an unlinked hotel row for the same partner before inserting. Drivers need no hotel row.
 */
async function adoptTx(
  tx: TxQueryFn,
  propertyId: string,
  p: ProfileRow,
  opts: { agentCode?: string; creditLimit?: number } = {},
): Promise<string | null> {
  if (p.kind === "driver") return null;

  if (p.kind === "agent") {
    const linked = await tx<{ id: string }>(
      `SELECT id::text FROM v2.agents WHERE property_id = $1::uuid AND registry_id = $2::uuid`,
      [propertyId, p.id],
    );
    if (linked[0]) return linked[0].id;
    const reuse = await tx<{ id: string }>(
      `UPDATE v2.agents SET registry_id = $2::uuid
       WHERE id = (
         SELECT id FROM v2.agents
         WHERE property_id = $1::uuid AND registry_id IS NULL
           AND v2.registry_name_key(name) = v2.registry_name_key($3)
         ORDER BY id LIMIT 1 FOR UPDATE
       )
       RETURNING id::text`,
      [propertyId, p.id, p.display_name],
    );
    if (reuse[0]) return reuse[0].id;
    const base = (opts.agentCode?.trim() || `R-${p.id.replace(/-/g, "").slice(0, 6)}`).toUpperCase();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const code = attempt === 0 ? base : `${base}-${attempt + 1}`;
      const ins = await tx<{ id: string }>(
        `INSERT INTO v2.agents (property_id, name, code, credit_limit, credit_hold, phone, email, website, registry_id)
         VALUES ($1::uuid, $2, $3, $4, false, $5, $6, $7, $8::uuid)
         ON CONFLICT (property_id, code) DO NOTHING
         RETURNING id::text`,
        [propertyId, p.display_name, code, opts.creditLimit ?? 0, p.phone, p.email, p.website, p.id],
      );
      if (ins[0]) return ins[0].id;
    }
    throw new RegistryError("Could not allocate an agent code for this hotel", "AGENT_CODE_TAKEN", 409);
  }

  if (p.kind === "guide") {
    const linked = await tx<{ id: string }>(
      `SELECT id::text FROM v2.tour_guides WHERE property_id = $1::uuid AND registry_id = $2::uuid`,
      [propertyId, p.id],
    );
    if (linked[0]) return linked[0].id;
    const reuse = await tx<{ id: string }>(
      `UPDATE v2.tour_guides SET registry_id = $2::uuid, active = true
       WHERE id = (
         SELECT id FROM v2.tour_guides
         WHERE property_id = $1::uuid AND registry_id IS NULL
           AND v2.registry_code_key(tcr_license_no) = v2.registry_code_key($3)
         ORDER BY id LIMIT 1 FOR UPDATE
       )
       RETURNING id::text`,
      [propertyId, p.id, p.license_no ?? ""],
    );
    if (reuse[0]) return reuse[0].id;
    const license = p.license_no?.trim() || `REG-${p.id.slice(0, 8)}`;
    const ins = await tx<{ id: string }>(
      `INSERT INTO v2.tour_guides (property_id, full_name, tcr_license_no, phone, languages, active, status, registry_id)
       VALUES ($1::uuid, $2, $3, $4, $5::text[], true, 'active', $6::uuid)
       RETURNING id::text`,
      [propertyId, p.display_name, license, p.phone, p.languages ?? [], p.id],
    );
    return ins[0]?.id ?? null;
  }

  const linked = await tx<{ id: string }>(
    `SELECT id::text FROM v2.fleet_vehicles WHERE property_id = $1::uuid AND registry_id = $2::uuid`,
    [propertyId, p.id],
  );
  if (linked[0]) return linked[0].id;
  const driver = p.linked_driver_id ? await loadProfileTx(tx, p.linked_driver_id, false) : null;
  const reuse = await tx<{ id: string }>(
    `UPDATE v2.fleet_vehicles SET registry_id = $2::uuid, driver_registry_id = COALESCE(driver_registry_id, $4::uuid)
     WHERE id = (
       SELECT id FROM v2.fleet_vehicles
       WHERE property_id = $1::uuid AND registry_id IS NULL
         AND v2.registry_code_key(plate) = v2.registry_code_key($3)
       ORDER BY id LIMIT 1 FOR UPDATE
     )
     RETURNING id::text`,
    [propertyId, p.id, p.plate ?? "", driver?.id ?? null],
  );
  if (reuse[0]) return reuse[0].id;
  const ins = await tx<{ id: string }>(
    `INSERT INTO v2.fleet_vehicles
       (property_id, plate, vehicle_type, seats, model, driver_name, driver_phone,
        rsta_expiry, insurance_expiry, active, registry_id, driver_registry_id)
     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::date, $9::date, true, $10::uuid, $11::uuid)
     RETURNING id::text`,
    [
      propertyId,
      p.plate,
      p.vehicle_type ?? "other",
      p.seats ?? 4,
      p.model,
      driver?.display_name ?? p.contact_person,
      driver?.phone ?? p.phone,
      p.rsta_expiry,
      p.insurance_expiry,
      p.id,
      driver?.id ?? null,
    ],
  );
  return ins[0]?.id ?? null;
}

// ── Hotel commands (shared with legacy agents.create / registry.upsertGuide) ─

export type SubmitOutcome =
  | { outcome: "created" | "existing"; profile: RegistryProfileDto; hotelRowId: string | null; replay: boolean }
  | { outcome: "needs_confirmation"; matches: Array<DuplicateMatch & { displayName: string; badge: string }> };

export async function submitRegistryProfile(
  raw: unknown,
  actor: Actor,
  opts: { agentCode?: string; creditLimit?: number } = {},
): Promise<CommandResult<SubmitOutcome>> {
  const input = submitSchema.parse(raw);
  if (actor.propertyId !== input.propertyId) {
    return { ok: false, error: "property_id mismatch", code: "TENANT" };
  }
  if (!canWriteRegistry(actor.role)) {
    return { ok: false, error: "Forbidden: registry submit", code: "FORBIDDEN" };
  }
  const fieldErrors = validateRegistrySubmission({
    kind: input.kind,
    displayName: input.displayName,
    licenseNo: input.licenseNo,
    plate: input.plate,
    phone: input.phone,
    email: input.email,
  });
  if (fieldErrors.length) {
    return { ok: false, error: fieldErrors.map((e) => e.message).join("; "), code: "VALIDATION" };
  }
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  try {
    const result = await withSqlTransaction<SubmitOutcome>(async (tx) => {
      const replayId = await replayedProfileId(tx, input.idempotencyKey);
      if (replayId) {
        const prof = await loadProfileTx(tx, replayId, false);
        if (!prof) throw new RegistryError("Replayed profile missing", "NOT_FOUND", 404);
        const hotelRowId = registryBookable(prof.status) ? await adoptTx(tx, input.propertyId, prof, opts) : null;
        return { outcome: "existing", profile: toDto(prof, { internal: false }), hotelRowId, replay: true };
      }

      const lockKey =
        normalizeRegistryCode(input.kind === "vehicle" ? input.plate : input.licenseNo) ||
        normalizeRegistryName(input.displayName);
      await tx(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`registry:${input.kind}:${lockKey}`]);

      const matches = await duplicateCandidates(tx, input);
      const strong = matches.find((m) => m.strength === "strong");
      if (strong) {
        const prof = await loadProfileTx(tx, strong.id, true);
        if (!prof) throw new RegistryError("Matched profile vanished", "NOT_FOUND", 404);
        if (!registryBookable(prof.status)) {
          throw new RegistryError(
            `${prof.display_name} is ${prof.status} in the national registry — contact Innora`,
            "REGISTRY_BLOCKED",
            409,
          );
        }
        const hotelRowId = await adoptTx(tx, input.propertyId, prof, opts);
        await logEvent(tx, {
          profileId: prof.id,
          action: "adopted",
          actor: actor.staffId,
          actorRole: actor.role,
          propertyId: input.propertyId,
          payload: { via: "submit", reason: strong.reason },
          idempotencyKey: input.idempotencyKey,
        });
        return { outcome: "existing", profile: toDto(prof, { internal: false }), hotelRowId, replay: false };
      }
      if (matches.length && !input.force) {
        const names = await tx<{ id: string; display_name: string; status: RegistryStatus }>(
          `SELECT id::text, display_name, status FROM v2.registry_profiles WHERE id = ANY($1::uuid[])`,
          [matches.map((m) => m.id)],
        );
        const byId = new Map(names.map((n) => [n.id, n]));
        return {
          outcome: "needs_confirmation",
          matches: matches.map((m) => ({
            ...m,
            displayName: byId.get(m.id)?.display_name ?? "",
            badge: registryBadge(m.status).label,
          })),
        };
      }

      const ins = await tx<{ id: string }>(
        `INSERT INTO v2.registry_profiles (
           kind, display_name, legal_name, license_no, license_expiry, plate, vehicle_type, seats, model,
           rsta_expiry, insurance_expiry, linked_driver_id, phone, email, website, address, contact_person,
           market, dzongkhag, languages, gender, bio, status, source, submitted_by_property_id, submitted_by
         ) VALUES (
           $1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10::date, $11::date, $12::uuid, $13, $14, $15, $16, $17,
           $18, $19, $20::text[], $21, $22, 'submitted', 'hotel', $23::uuid, $24
         ) RETURNING id::text`,
        [
          input.kind,
          input.displayName,
          input.legalName ?? null,
          input.licenseNo ?? null,
          input.licenseExpiry ?? null,
          input.kind === "vehicle" ? input.plate ?? null : null,
          input.kind === "vehicle" ? input.vehicleType ?? "other" : null,
          input.kind === "vehicle" ? input.seats ?? null : null,
          input.model ?? null,
          input.rstaExpiry ?? null,
          input.insuranceExpiry ?? null,
          input.kind === "vehicle" ? input.linkedDriverId ?? null : null,
          input.phone ?? null,
          normalizeRegistryEmail(input.email) || null,
          input.website ?? null,
          input.address ?? null,
          input.contactPerson ?? null,
          input.kind === "agent" ? input.market ?? "bhutan" : null,
          input.dzongkhag ?? null,
          input.languages ?? [],
          input.gender ?? null,
          input.bio ?? null,
          input.propertyId,
          actor.staffId,
        ],
      );
      const prof = await loadProfileTx(tx, ins[0]!.id, true);
      if (!prof) throw new RegistryError("Insert failed", "INTERNAL", 500);
      const hotelRowId = await adoptTx(tx, input.propertyId, prof, opts);
      await logEvent(tx, {
        profileId: prof.id,
        action: "submitted",
        actor: actor.staffId,
        actorRole: actor.role,
        propertyId: input.propertyId,
        payload: { weakMatches: matches.map((m) => m.id) },
        idempotencyKey: input.idempotencyKey,
      });
      return { outcome: "created", profile: toDto(prof, { internal: false }), hotelRowId, replay: false };
    });
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof RegistryError) return { ok: false, error: err.message, code: err.code };
    if (isUniqueViolation(err)) {
      return { ok: false, error: "Another registry profile already uses this licence or plate", code: "DUPLICATE" };
    }
    throw err;
  }
}

export async function adoptRegistryProfile(
  raw: unknown,
  actor: Actor,
): Promise<CommandResult<{ profile: RegistryProfileDto; hotelRowId: string | null }>> {
  const input = adoptSchema.parse(raw);
  if (actor.propertyId !== input.propertyId) {
    return { ok: false, error: "property_id mismatch", code: "TENANT" };
  }
  if (!canWriteRegistry(actor.role)) {
    return { ok: false, error: "Forbidden: registry adopt", code: "FORBIDDEN" };
  }
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    const data = await withSqlTransaction(async (tx) => {
      let prof = await loadProfileTx(tx, input.profileId, true);
      if (prof?.status === "merged" && prof.merged_into_id) {
        prof = await loadProfileTx(tx, prof.merged_into_id, true);
      }
      if (!prof) throw new RegistryError("Registry profile not found", "NOT_FOUND", 404);
      if (!registryBookable(prof.status)) {
        throw new RegistryError(`${prof.display_name} is ${prof.status} — cannot be used`, "REGISTRY_BLOCKED", 409);
      }
      const replay = await replayedProfileId(tx, input.idempotencyKey);
      const hotelRowId = await adoptTx(tx, input.propertyId, prof);
      if (!replay) {
        await logEvent(tx, {
          profileId: prof.id,
          action: "adopted",
          actor: actor.staffId,
          actorRole: actor.role,
          propertyId: input.propertyId,
          idempotencyKey: input.idempotencyKey,
        });
      }
      return { profile: toDto(prof, { internal: false }), hotelRowId };
    });
    return { ok: true, data };
  } catch (err) {
    if (err instanceof RegistryError) return { ok: false, error: err.message, code: err.code };
    if (isUniqueViolation(err)) {
      return { ok: false, error: "This hotel already has a row with that code, licence or plate", code: "DUPLICATE" };
    }
    throw err;
  }
}

registerCommand("registry.submit", async (raw, ctx) => submitRegistryProfile(raw, ctx.actor));
registerCommand("registry.adopt", async (raw, ctx) => adoptRegistryProfile(raw, ctx.actor));

// ── Files ──────────────────────────────────────────────────────────────────

function sniffMime(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  if (buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

type FileActor =
  | { kind: "superadmin"; staff: PlatformStaff }
  | { kind: "hotel"; claims: DeskTokenClaims };

async function storeFile(
  actor: FileActor,
  input: z.infer<typeof fileSchema>,
): Promise<{ id: string; deduped: boolean }> {
  const b64 = input.dataBase64.replace(/^data:[^;]+;base64,/, "");
  const buf = Buffer.from(b64, "base64");
  if (buf.length === 0) throw new RegistryError("Empty file", "VALIDATION");
  if (buf.length > MAX_FILE_BYTES) throw new RegistryError("File is larger than 3 MB — resize and retry", "FILE_TOO_LARGE", 413);
  const sniffed = sniffMime(buf);
  if (sniffed !== input.mime) throw new RegistryError("File content does not match its type", "FILE_TYPE", 415);
  if (input.docKind === "photo" && input.mime === "application/pdf") {
    throw new RegistryError("Profile photo must be an image", "FILE_TYPE", 415);
  }
  const sha = createHash("sha256").update(buf).digest("hex");

  return withSqlTransaction(async (tx) => {
    const prof = await loadProfileTx(tx, input.profileId, true);
    if (!prof || prof.status === "merged") throw new RegistryError("Registry profile not found", "NOT_FOUND", 404);
    const uploader = actor.kind === "superadmin" ? `innora:${actor.staff.email}` : actor.claims.staffId ?? actor.claims.sub;
    const propertyId = actor.kind === "hotel" ? actor.claims.propertyId : null;
    if (actor.kind === "hotel") {
      const uses = await tx<{ ok: boolean }>(
        `SELECT (
           $2::uuid = $3::uuid
           OR EXISTS (SELECT 1 FROM v2.agents WHERE property_id = $2::uuid AND registry_id = $1::uuid)
           OR EXISTS (SELECT 1 FROM v2.tour_guides WHERE property_id = $2::uuid AND registry_id = $1::uuid)
           OR EXISTS (SELECT 1 FROM v2.fleet_vehicles WHERE property_id = $2::uuid
                      AND (registry_id = $1::uuid OR driver_registry_id = $1::uuid))
         ) AS ok`,
        [prof.id, actor.claims.propertyId, prof.submitted_by_property_id ?? PLATFORM_SCOPE_PROPERTY_ID],
      );
      if (!uses[0]?.ok) {
        throw new RegistryError("Only hotels that submitted or use this partner can add documents", "FORBIDDEN", 403);
      }
      if (prof.status === "verified" && input.docKind === "photo") {
        throw new RegistryError("Verified profile photos are managed by Innora", "FORBIDDEN", 403);
      }
    }
    const ins = await tx<{ id: string }>(
      `INSERT INTO v2.registry_files
         (profile_id, doc_kind, mime, byte_size, sha256, content, uploaded_by, uploaded_by_property_id)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::uuid)
       ON CONFLICT (profile_id, doc_kind, sha256) WHERE superseded_at IS NULL DO NOTHING
       RETURNING id::text`,
      [prof.id, input.docKind, input.mime, buf.length, sha, buf, uploader, propertyId],
    );
    let fileId = ins[0]?.id ?? null;
    const deduped = !fileId;
    if (!fileId) {
      const existing = await tx<{ id: string }>(
        `SELECT id::text FROM v2.registry_files
         WHERE profile_id = $1::uuid AND doc_kind = $2 AND sha256 = $3 AND superseded_at IS NULL`,
        [prof.id, input.docKind, sha],
      );
      fileId = existing[0]?.id ?? null;
    }
    if (!fileId) throw new RegistryError("File store failed", "INTERNAL", 500);
    if (input.docKind === "photo" && !deduped) {
      await tx(
        `UPDATE v2.registry_files SET superseded_at = now()
         WHERE profile_id = $1::uuid AND doc_kind = 'photo' AND superseded_at IS NULL AND id <> $2::uuid`,
        [prof.id, fileId],
      );
      await tx(`UPDATE v2.registry_profiles SET photo_file_id = $2::uuid, updated_at = now() WHERE id = $1::uuid`, [
        prof.id,
        fileId,
      ]);
    }
    if (!deduped) {
      await logEvent(tx, {
        profileId: prof.id,
        action: "file_uploaded",
        actor: uploader,
        actorRole: actor.kind === "superadmin" ? "super_admin" : actor.claims.deskRole ?? actor.claims.role,
        propertyId,
        payload: { fileId, docKind: input.docKind, bytes: buf.length },
      });
    }
    return { id: fileId, deduped };
  });
}

type FileMeta = { id: string; doc_kind: string; mime: string; byte_size: number; uploaded_by: string; created_at: string };

async function listFiles(profileId: string): Promise<FileMeta[]> {
  return queryParams<FileMeta>(
    `SELECT id::text, doc_kind, mime, byte_size, uploaded_by, created_at::text
     FROM v2.registry_files WHERE profile_id = $1::uuid AND superseded_at IS NULL
     ORDER BY created_at DESC`,
    [profileId],
  );
}

function sendError(reply: FastifyReply, err: unknown, log: FastifyRequest["log"], context: string) {
  if (err instanceof RegistryError) {
    return reply.code(err.httpStatus).send({ ok: false, error: err.message, code: err.code });
  }
  if (err instanceof z.ZodError) {
    return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid request", code: "VALIDATION" });
  }
  if (isUniqueViolation(err)) {
    return reply.code(409).send({ ok: false, error: "Another profile already uses this licence or plate", code: "DUPLICATE" });
  }
  log.error({ err }, context);
  return reply.code(500).send({ ok: false, error: err instanceof Error ? err.message : "Registry request failed" });
}

// ── Routes ─────────────────────────────────────────────────────────────────

export async function registerPartnerRegistryRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/auth/platform/login", async (req, reply) => {
    const body = z
      .object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(6).max(128) })
      .safeParse(req.body ?? {});
    if (!body.success) return reply.code(400).send({ ok: false, error: "Email and password required" });
    if (!dbReady(reply)) return reply;
    const auth = await gotrueSignInWithPassword(body.data.email, body.data.password);
    if (!auth.ok) {
      return reply.code(auth.status === 503 ? 503 : 401).send({ ok: false, error: auth.error });
    }
    const staff = await queryParams<PlatformStaff>(
      `SELECT id::text, email, display_name FROM v2.platform_staff
       WHERE lower(email) = $1 AND active AND role = 'super_admin'`,
      [body.data.email],
    );
    if (!staff[0]) {
      req.log.warn({ email: body.data.email }, "[platform/login] not platform staff");
      return reply.code(403).send({ ok: false, error: "This account is not Innora platform staff" });
    }
    const token = issueDeskToken({
      sub: staff[0].id,
      role: "super_admin",
      propertyId: PLATFORM_SCOPE_PROPERTY_ID,
      staffName: staff[0].display_name,
      deskRole: "platform_admin",
      homeRoute: "/superadmin",
    });
    return { ok: true, token, staff: { id: staff[0].id, email: staff[0].email, displayName: staff[0].display_name } };
  });

  app.get("/v1/superadmin/me", async (req, reply) => {
    const staff = await superadmin(req, reply);
    if (!staff) return reply;
    return { ok: true, staff: { id: staff.id, email: staff.email, displayName: staff.display_name } };
  });

  app.get("/v1/registry/search", async (req, reply) => {
    const claims = hotelClaims(req, reply);
    if (!claims) return reply;
    if (!dbReady(reply)) return reply;
    try {
      const q = searchQuery.parse(req.query ?? {});
      if (q.propertyId !== claims.propertyId) {
        return reply.code(403).send({ ok: false, error: "Property does not match active session" });
      }
      const term = q.q?.trim() ?? "";
      const rows = await queryParams<ProfileRow & { hotel_row_id: string | null; total: number }>(
        `SELECT ${PROFILE_COLUMNS},
           CASE p.kind
             WHEN 'agent' THEN (SELECT a.id::text FROM v2.agents a WHERE a.property_id = $1::uuid AND a.registry_id = p.id LIMIT 1)
             WHEN 'guide' THEN (SELECT g.id::text FROM v2.tour_guides g WHERE g.property_id = $1::uuid AND g.registry_id = p.id LIMIT 1)
             WHEN 'vehicle' THEN (SELECT f.id::text FROM v2.fleet_vehicles f WHERE f.property_id = $1::uuid AND f.registry_id = p.id LIMIT 1)
             ELSE NULL
           END AS hotel_row_id,
           count(*) OVER ()::int AS total
         FROM v2.registry_profiles p
         WHERE p.status IN ('listed', 'submitted', 'verified')
           AND ($2::text IS NULL OR p.kind = $2)
           AND ($3 = '0' OR p.status = 'verified')
           AND (
             $4 = ''
             OR p.display_name ILIKE '%' || $4 || '%'
             OR p.contact_person ILIKE '%' || $4 || '%'
             OR ($5 <> '' AND (v2.registry_code_key(p.license_no) LIKE $5 || '%' OR v2.registry_code_key(p.plate) LIKE $5 || '%'))
             OR p.phone ILIKE '%' || $4 || '%'
             OR p.email ILIKE '%' || $4 || '%'
           )
         ORDER BY (p.status = 'verified') DESC, p.display_name ASC
         LIMIT $6 OFFSET $7`,
        [
          claims.propertyId,
          q.kind ?? null,
          q.verifiedOnly ?? "0",
          term,
          term.length >= 3 ? normalizeRegistryCode(term) : "",
          q.limit,
          q.offset,
        ],
      );
      return {
        ok: true,
        total: rows[0]?.total ?? 0,
        profiles: rows.map((r) => ({ ...toDto(r, { internal: false }), hotelRowId: r.hotel_row_id })),
      };
    } catch (err) {
      return sendError(reply, err, req.log, "registry/search failed");
    }
  });

  app.get<{ Params: { id: string } }>("/v1/registry/profile/:id", async (req, reply) => {
    const claims = hotelClaims(req, reply);
    if (!claims) return reply;
    if (!dbReady(reply)) return reply;
    try {
      const id = z.string().uuid().parse(req.params.id);
      const rows = await queryParams<ProfileRow>(`SELECT ${PROFILE_COLUMNS} FROM v2.registry_profiles p WHERE p.id = $1::uuid`, [id]);
      if (!rows[0]) return reply.code(404).send({ ok: false, error: "Registry profile not found" });
      const files = await listFiles(id);
      return {
        ok: true,
        profile: toDto(rows[0], { internal: false }),
        files: files.map((f) => ({ id: f.id, docKind: f.doc_kind, mime: f.mime, bytes: f.byte_size, createdAt: f.created_at })),
      };
    } catch (err) {
      return sendError(reply, err, req.log, "registry/profile failed");
    }
  });

  app.post("/v1/registry/files", { bodyLimit: 6 * 1024 * 1024 }, async (req, reply) => {
    const claims = deskClaims(req);
    if (!claims) return reply.code(401).send({ ok: false, error: "Authentication required" });
    if (!dbReady(reply)) return reply;
    try {
      const input = fileSchema.parse(req.body ?? {});
      let actor: FileActor;
      if (claims.role === "super_admin") {
        const staff = await superadmin(req, reply);
        if (!staff) return reply;
        actor = { kind: "superadmin", staff };
      } else {
        if (claims.role !== "staff" && claims.role !== "owner") {
          return reply.code(403).send({ ok: false, error: "Hotel staff session required" });
        }
        if (!canWriteRegistry(claims.deskRole ?? claims.role)) {
          return reply.code(403).send({ ok: false, error: "Forbidden: registry documents" });
        }
        actor = { kind: "hotel", claims };
      }
      const stored = await storeFile(actor, input);
      return { ok: true, fileId: stored.id, deduped: stored.deduped };
    } catch (err) {
      return sendError(reply, err, req.log, "registry/files upload failed");
    }
  });

  app.get<{ Params: { id: string } }>("/v1/registry/files/:id", async (req, reply) => {
    const claims = deskClaims(req);
    if (!claims || !["staff", "owner", "super_admin"].includes(claims.role)) {
      return reply.code(403).send({ ok: false, error: "Hotel or platform session required" });
    }
    if (!dbReady(reply)) return reply;
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) return reply.code(400).send({ ok: false, error: "Valid file id required" });
    if (claims.role === "super_admin") {
      const staff = await superadmin(req, reply);
      if (!staff) return reply;
    }
    const hotelPid = claims.role === "super_admin" ? null : claims.propertyId;
    const rows = await queryParams<{ mime: string; content: Buffer }>(
      `SELECT f.mime, f.content
       FROM v2.registry_files f
       JOIN v2.registry_profiles p ON p.id = f.profile_id
       WHERE f.id = $1::uuid
         AND (
           $2::uuid IS NULL
           OR (f.doc_kind = 'photo' AND p.photo_file_id = f.id)
           OR p.submitted_by_property_id = $2::uuid
           OR EXISTS (SELECT 1 FROM v2.agents a WHERE a.property_id = $2::uuid AND a.registry_id = p.id)
           OR EXISTS (SELECT 1 FROM v2.tour_guides g WHERE g.property_id = $2::uuid AND g.registry_id = p.id)
           OR EXISTS (SELECT 1 FROM v2.fleet_vehicles v WHERE v.property_id = $2::uuid
                      AND (v.registry_id = p.id OR v.driver_registry_id = p.id))
         )`,
      [id.data, hotelPid],
    );
    if (!rows[0]) return reply.code(404).send({ ok: false, error: "File not found" });
    reply.header("Cache-Control", "private, max-age=300");
    reply.header("Content-Disposition", "inline");
    return reply.type(rows[0].mime).send(Buffer.from(rows[0].content));
  });

  // ── Superadmin ──

  app.get("/v1/superadmin/registry/queue", async (req, reply) => {
    const staff = await superadmin(req, reply);
    if (!staff) return reply;
    try {
      const q = queueQuery.parse(req.query ?? {});
      const term = q.q?.trim() ?? "";
      const rows = await queryParams<
        ProfileRow & { total: number; submitted_by_property_name: string | null; hotels_using: number; file_count: number }
      >(
        `SELECT ${PROFILE_COLUMNS},
           sp.name AS submitted_by_property_name,
           ((SELECT count(*) FROM v2.agents a WHERE a.registry_id = p.id)
            + (SELECT count(*) FROM v2.tour_guides g WHERE g.registry_id = p.id)
            + (SELECT count(*) FROM v2.fleet_vehicles f WHERE f.registry_id = p.id OR f.driver_registry_id = p.id))::int AS hotels_using,
           (SELECT count(*) FROM v2.registry_files rf WHERE rf.profile_id = p.id AND rf.superseded_at IS NULL)::int AS file_count,
           count(*) OVER ()::int AS total
         FROM v2.registry_profiles p
         LEFT JOIN v2.properties sp ON sp.id = p.submitted_by_property_id
         WHERE ($1::text IS NULL OR p.status = $1)
           AND ($2::text IS NULL OR p.kind = $2)
           AND (
             $3 = ''
             OR p.display_name ILIKE '%' || $3 || '%'
             OR p.phone ILIKE '%' || $3 || '%'
             OR p.email ILIKE '%' || $3 || '%'
             OR ($4 <> '' AND (v2.registry_code_key(p.license_no) LIKE $4 || '%' OR v2.registry_code_key(p.plate) LIKE $4 || '%'))
           )
         ORDER BY CASE WHEN p.status = 'submitted' THEN p.created_at END DESC NULLS LAST, p.display_name ASC
         LIMIT $5 OFFSET $6`,
        [q.status ?? null, q.kind ?? null, term, term.length >= 3 ? normalizeRegistryCode(term) : "", q.limit, q.offset],
      );
      const counts = await queryParams<{ kind: RegistryKind; status: RegistryStatus; n: number }>(
        `SELECT kind, status, count(*)::int AS n FROM v2.registry_profiles GROUP BY kind, status`,
      );
      return {
        ok: true,
        total: rows[0]?.total ?? 0,
        counts,
        profiles: rows.map((r) => ({
          ...toDto(r, { internal: true }),
          submittedByPropertyName: r.submitted_by_property_name,
          hotelsUsing: r.hotels_using,
          fileCount: r.file_count,
        })),
      };
    } catch (err) {
      return sendError(reply, err, req.log, "superadmin/registry/queue failed");
    }
  });

  app.get<{ Params: { id: string } }>("/v1/superadmin/registry/profile/:id", async (req, reply) => {
    const staff = await superadmin(req, reply);
    if (!staff) return reply;
    try {
      const id = z.string().uuid().parse(req.params.id);
      const rows = await queryParams<ProfileRow>(`SELECT ${PROFILE_COLUMNS} FROM v2.registry_profiles p WHERE p.id = $1::uuid`, [id]);
      const prof = rows[0];
      if (!prof) return reply.code(404).send({ ok: false, error: "Registry profile not found" });
      const [files, events, hotels, dupes] = await Promise.all([
        listFiles(id),
        queryParams<{ action: string; actor: string; actor_role: string; property_name: string | null; payload: unknown; created_at: string }>(
          `SELECT e.action, e.actor, e.actor_role, pr.name AS property_name, e.payload, e.created_at::text
           FROM v2.registry_events e LEFT JOIN v2.properties pr ON pr.id = e.property_id
           WHERE e.profile_id = $1::uuid ORDER BY e.created_at DESC LIMIT 40`,
          [id],
        ),
        queryParams<{ property_id: string; name: string; slug: string }>(
          `SELECT DISTINCT pr.id::text AS property_id, pr.name, pr.slug FROM v2.properties pr
           WHERE EXISTS (SELECT 1 FROM v2.agents a WHERE a.property_id = pr.id AND a.registry_id = $1::uuid)
              OR EXISTS (SELECT 1 FROM v2.tour_guides g WHERE g.property_id = pr.id AND g.registry_id = $1::uuid)
              OR EXISTS (SELECT 1 FROM v2.fleet_vehicles f WHERE f.property_id = pr.id
                         AND (f.registry_id = $1::uuid OR f.driver_registry_id = $1::uuid))
           ORDER BY pr.name`,
          [id],
        ),
        duplicateCandidates(
          <T,>(sql: string, params?: ReadonlyArray<unknown>) => queryParams<T>(sql, params ?? []),
          {
            kind: prof.kind,
            displayName: prof.display_name,
            licenseNo: prof.license_no,
            plate: prof.plate,
            phone: prof.phone,
            email: prof.email,
          },
          prof.id,
        ),
      ]);
      const hasPhoto = Boolean(prof.photo_file_id);
      const hasLicenseDoc = files.some((f) =>
        prof.kind === "vehicle" ? f.doc_kind === "rsta" || f.doc_kind === "license" : f.doc_kind === "license" || f.doc_kind === "permit",
      );
      const dupeNames = dupes.length
        ? await queryParams<{ id: string; display_name: string }>(
            `SELECT id::text, display_name FROM v2.registry_profiles WHERE id = ANY($1::uuid[])`,
            [dupes.map((d) => d.id)],
          )
        : [];
      const nameById = new Map(dupeNames.map((d) => [d.id, d.display_name]));
      return {
        ok: true,
        profile: toDto(prof, { internal: true }),
        readiness: registryVerifyReadiness({
          kind: prof.kind,
          displayName: prof.display_name,
          licenseNo: prof.license_no,
          plate: prof.plate,
          phone: prof.phone,
          email: prof.email,
          hasPhoto,
          hasLicenseDoc,
        }),
        files: files.map((f) => ({
          id: f.id,
          docKind: f.doc_kind,
          mime: f.mime,
          bytes: f.byte_size,
          uploadedBy: f.uploaded_by,
          createdAt: f.created_at,
        })),
        events: events.map((e) => ({
          action: e.action,
          actor: e.actor,
          actorRole: e.actor_role,
          propertyName: e.property_name,
          payload: e.payload,
          createdAt: e.created_at,
        })),
        hotels: hotels.map((h) => ({ propertyId: h.property_id, name: h.name, slug: h.slug })),
        duplicates: dupes.map((d) => ({ ...d, displayName: nameById.get(d.id) ?? "" })),
      };
    } catch (err) {
      return sendError(reply, err, req.log, "superadmin/registry/profile failed");
    }
  });

  app.post("/v1/superadmin/registry/create", async (req, reply) => {
    const staff = await superadmin(req, reply);
    if (!staff) return reply;
    try {
      const input = createSchema.parse(req.body ?? {});
      const errors = validateRegistrySubmission(input);
      if (errors.length) return reply.code(400).send({ ok: false, error: errors.map((e) => e.message).join("; ") });
      const id = await withSqlTransaction(async (tx) => {
        const ins = await tx<{ id: string }>(
          `INSERT INTO v2.registry_profiles (
             kind, display_name, legal_name, license_no, license_expiry, plate, vehicle_type, seats, model,
             rsta_expiry, insurance_expiry, linked_driver_id, phone, email, website, address, contact_person,
             market, dzongkhag, languages, gender, bio, internal_notes, status, source, submitted_by
           ) VALUES (
             $1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10::date, $11::date, $12::uuid, $13, $14, $15, $16, $17,
             $18, $19, $20::text[], $21, $22, $23, 'listed', 'superadmin', $24
           ) RETURNING id::text`,
          [
            input.kind,
            input.displayName,
            input.legalName ?? null,
            input.licenseNo ?? null,
            input.licenseExpiry ?? null,
            input.kind === "vehicle" ? input.plate ?? null : null,
            input.kind === "vehicle" ? input.vehicleType ?? "other" : null,
            input.kind === "vehicle" ? input.seats ?? null : null,
            input.model ?? null,
            input.rstaExpiry ?? null,
            input.insuranceExpiry ?? null,
            input.kind === "vehicle" ? input.linkedDriverId ?? null : null,
            input.phone ?? null,
            normalizeRegistryEmail(input.email) || null,
            input.website ?? null,
            input.address ?? null,
            input.contactPerson ?? null,
            input.kind === "agent" ? input.market ?? "bhutan" : null,
            input.dzongkhag ?? null,
            input.languages ?? [],
            input.gender ?? null,
            input.bio ?? null,
            input.internalNotes ?? null,
            `innora:${staff.email}`,
          ],
        );
        const newId = ins[0]!.id;
        await logEvent(tx, { profileId: newId, action: "created", actor: `innora:${staff.email}`, actorRole: "super_admin" });
        return newId;
      });
      return { ok: true, profileId: id };
    } catch (err) {
      return sendError(reply, err, req.log, "superadmin/registry/create failed");
    }
  });

  app.post<{ Params: { id: string } }>("/v1/superadmin/registry/profile/:id/update", async (req, reply) => {
    const staff = await superadmin(req, reply);
    if (!staff) return reply;
    try {
      const id = z.string().uuid().parse(req.params.id);
      const patch = updateSchema.parse(req.body ?? {}) as Record<string, unknown>;
      const columnFor: Record<string, { col: string; cast?: string }> = {
        displayName: { col: "display_name" },
        legalName: { col: "legal_name" },
        licenseNo: { col: "license_no" },
        licenseExpiry: { col: "license_expiry", cast: "date" },
        plate: { col: "plate" },
        vehicleType: { col: "vehicle_type" },
        seats: { col: "seats", cast: "int" },
        model: { col: "model" },
        rstaExpiry: { col: "rsta_expiry", cast: "date" },
        insuranceExpiry: { col: "insurance_expiry", cast: "date" },
        linkedDriverId: { col: "linked_driver_id", cast: "uuid" },
        phone: { col: "phone" },
        email: { col: "email" },
        website: { col: "website" },
        address: { col: "address" },
        contactPerson: { col: "contact_person" },
        market: { col: "market" },
        dzongkhag: { col: "dzongkhag" },
        languages: { col: "languages", cast: "text[]" },
        gender: { col: "gender" },
        bio: { col: "bio" },
        internalNotes: { col: "internal_notes" },
      };
      const sets: string[] = [];
      const params: unknown[] = [id];
      for (const [key, value] of Object.entries(patch)) {
        const spec = columnFor[key];
        if (!spec || value === undefined) continue;
        const v = key === "email" && typeof value === "string" ? normalizeRegistryEmail(value) || null : value;
        params.push(v);
        sets.push(`${spec.col} = $${params.length}${spec.cast ? `::${spec.cast}` : ""}`);
      }
      if (!sets.length) return reply.code(400).send({ ok: false, error: "Nothing to update" });
      await withSqlTransaction(async (tx) => {
        const prof = await loadProfileTx(tx, id, true);
        if (!prof) throw new RegistryError("Registry profile not found", "NOT_FOUND", 404);
        if (prof.status === "merged") throw new RegistryError("Merged profiles are read-only", "MERGED", 409);
        if (patch.linkedDriverId) {
          if (prof.kind !== "vehicle") throw new RegistryError("Only vehicles link a driver", "VALIDATION");
          const d = await loadProfileTx(tx, String(patch.linkedDriverId), false);
          if (!d || d.kind !== "driver" || d.status === "merged") {
            throw new RegistryError("Linked driver must be an active driver profile", "VALIDATION");
          }
        }
        await tx(`UPDATE v2.registry_profiles SET ${sets.join(", ")}, updated_at = now() WHERE id = $1::uuid`, params);
        await logEvent(tx, {
          profileId: id,
          action: "updated",
          actor: `innora:${staff.email}`,
          actorRole: "super_admin",
          payload: { fields: Object.keys(patch).filter((k) => patch[k] !== undefined) },
        });
      });
      return { ok: true };
    } catch (err) {
      return sendError(reply, err, req.log, "superadmin/registry/update failed");
    }
  });

  app.post<{ Params: { id: string } }>("/v1/superadmin/registry/profile/:id/action", async (req, reply) => {
    const staff = await superadmin(req, reply);
    if (!staff) return reply;
    try {
      const id = z.string().uuid().parse(req.params.id);
      const input = actionSchema.parse(req.body ?? {});
      const actorLabel = `innora:${staff.email}`;
      const result = await withSqlTransaction(async (tx) => {
        if (await replayedProfileId(tx, input.idempotencyKey)) {
          const cur = await loadProfileTx(tx, id, false);
          return { status: cur?.status ?? null, replay: true };
        }
        const prof = await loadProfileTx(tx, id, true);
        if (!prof) throw new RegistryError("Registry profile not found", "NOT_FOUND", 404);
        const move = registryTransition(prof.status, input.action);
        if (!move.ok) throw new RegistryError(move.error, "INVALID_TRANSITION", 409);
        if ((input.action === "reject" || input.action === "suspend") && !input.reason?.trim()) {
          throw new RegistryError("A reason is required", "VALIDATION");
        }

        if (input.action === "verify") {
          const docs = await tx<{ doc_kind: string }>(
            `SELECT DISTINCT doc_kind FROM v2.registry_files WHERE profile_id = $1::uuid AND superseded_at IS NULL`,
            [id],
          );
          const kinds = new Set(docs.map((d) => d.doc_kind));
          const ready = registryVerifyReadiness({
            kind: prof.kind,
            displayName: prof.display_name,
            licenseNo: prof.license_no,
            plate: prof.plate,
            phone: prof.phone,
            email: prof.email,
            hasPhoto: Boolean(prof.photo_file_id),
            hasLicenseDoc:
              prof.kind === "vehicle" ? kinds.has("rsta") || kinds.has("license") : kinds.has("license") || kinds.has("permit"),
          });
          if (!ready.ok) throw new RegistryError(`Profile incomplete: ${ready.missing.join(", ")}`, "INCOMPLETE", 422);
          await tx(
            `UPDATE v2.registry_profiles
             SET status = 'verified', verified_at = now(), verified_by = $2, status_reason = NULL, updated_at = now()
             WHERE id = $1::uuid`,
            [id, actorLabel],
          );
        } else if (input.action === "merge") {
          if (!input.mergeIntoId || input.mergeIntoId === id) {
            throw new RegistryError("Choose a different surviving profile", "VALIDATION");
          }
          const target = await loadProfileTx(tx, input.mergeIntoId, true);
          if (!target || target.kind !== prof.kind || target.status === "merged") {
            throw new RegistryError("Surviving profile must be an active profile of the same kind", "VALIDATION");
          }
          await tx(
            `UPDATE v2.registry_profiles
             SET status = 'merged', merged_into_id = $2::uuid, status_reason = $3, updated_at = now()
             WHERE id = $1::uuid`,
            [id, target.id, input.reason ?? `Merged into ${target.display_name}`],
          );
          for (const table of ["agents", "tour_guides", "fleet_vehicles"] as const) {
            await tx(
              `UPDATE v2.${table} h SET registry_id = $2::uuid
               WHERE h.registry_id = $1::uuid
                 AND NOT EXISTS (SELECT 1 FROM v2.${table} x WHERE x.property_id = h.property_id AND x.registry_id = $2::uuid)`,
              [id, target.id],
            );
          }
          await tx(`UPDATE v2.fleet_vehicles SET driver_registry_id = $2::uuid WHERE driver_registry_id = $1::uuid`, [
            id,
            target.id,
          ]);
          await logEvent(tx, {
            profileId: target.id,
            action: "merge_absorbed",
            actor: actorLabel,
            actorRole: "super_admin",
            payload: { from: id },
          });
        } else {
          await tx(
            `UPDATE v2.registry_profiles
             SET status = $2, status_reason = $3,
                 verified_at = CASE WHEN $2 = 'verified' THEN verified_at ELSE NULL END,
                 verified_by = CASE WHEN $2 = 'verified' THEN verified_by ELSE NULL END,
                 updated_at = now()
             WHERE id = $1::uuid`,
            [id, move.to, input.reason?.trim() || null],
          );
        }
        await logEvent(tx, {
          profileId: id,
          action: input.action,
          actor: actorLabel,
          actorRole: "super_admin",
          payload: { from: prof.status, to: move.to, reason: input.reason ?? null, mergeIntoId: input.mergeIntoId ?? null },
          idempotencyKey: input.idempotencyKey,
        });
        return { status: move.to, replay: false };
      });
      return { ok: true, ...result };
    } catch (err) {
      return sendError(reply, err, req.log, "superadmin/registry/action failed");
    }
  });

  app.post("/v1/superadmin/registry/files", { bodyLimit: 6 * 1024 * 1024 }, async (req, reply) => {
    const staff = await superadmin(req, reply);
    if (!staff) return reply;
    try {
      const input = fileSchema.parse(req.body ?? {});
      const stored = await storeFile({ kind: "superadmin", staff }, input);
      return { ok: true, fileId: stored.id, deduped: stored.deduped };
    } catch (err) {
      return sendError(reply, err, req.log, "superadmin/registry/files failed");
    }
  });
}
