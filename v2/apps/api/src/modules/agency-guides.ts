/**
 * M03 — agency.guide.* commands
 */
import {
  agencyOrgIdFromActor,
  permission,
  sortAgencyGuides,
} from "@hos-v2/domain";
import { queryRaw, requireDb } from "@hos-v2/db";
import { z } from "zod";
import { assertPermission, idempotencyKeySchema } from "../platform/command.js";
import { registerCommand } from "./registry.js";

function sqlUuid(id: string): string | null {
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return null;
  return parsed.data.replace(/'/g, "''");
}

function sqlText(value: string): string {
  return value.replace(/'/g, "''");
}

type GuideRow = {
  id: string;
  full_name: string;
  license_no: string | null;
  languages: string[] | null;
  phone: string | null;
  preferred: boolean;
  status: string;
  notes: string | null;
};

function mapGuide(r: GuideRow) {
  return {
    id: r.id,
    fullName: r.full_name,
    licenseNo: r.license_no,
    languages: r.languages ?? [],
    phone: r.phone,
    preferred: r.preferred,
    status: r.status as "active" | "inactive",
    notes: r.notes,
  };
}

registerCommand("agency.guide.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "guides.read"));
  if (denied) return denied;
  let orgId: string;
  try {
    orgId = agencyOrgIdFromActor(ctx.actor);
  } catch {
    return { ok: false, error: "No agency organisation on session", code: "NO_AGENCY_ORG" };
  }
  const safe = sqlUuid(orgId);
  if (!safe) return { ok: false, error: "Invalid org", code: "VALIDATION" };
  const input = z
    .object({ includeInactive: z.boolean().optional() })
    .safeParse(raw ?? {});
  const includeInactive = input.success && input.data.includeInactive === true;

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const rows = (await queryRaw(
    `SELECT id::text AS id, full_name, license_no, languages, phone, preferred, status, notes
     FROM v2.agency_guides
     WHERE agency_org_id = '${safe}'::uuid
       ${includeInactive ? "" : "AND status = 'active'"}
     ORDER BY preferred DESC, full_name ASC`,
  )) as GuideRow[];

  const guides = sortAgencyGuides(
    rows.map((r) => ({
      preferred: Boolean(r.preferred),
      fullName: r.full_name,
      status: r.status,
      guide: mapGuide(r),
    })),
  ).map((x) => x.guide);

  return { ok: true, data: { guides } };
});

registerCommand("agency.guide.create", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "guides.write"));
  if (denied) return denied;
  let orgId: string;
  try {
    orgId = agencyOrgIdFromActor(ctx.actor);
  } catch {
    return { ok: false, error: "No agency organisation on session", code: "NO_AGENCY_ORG" };
  }
  const parsed = z
    .object({
      fullName: z.string().trim().min(1).max(200),
      phone: z.string().trim().max(40).optional().nullable(),
      licenseNo: z.string().trim().max(80).optional().nullable(),
      languages: z.array(z.string().trim().min(1)).max(12).optional(),
      preferred: z.boolean().optional(),
      notes: z.string().trim().max(500).optional().nullable(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid guide payload", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(orgId);
  if (!safeOrg) return { ok: false, error: "Invalid org", code: "VALIDATION" };

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const d = parsed.data;
  const langs = (d.languages ?? []).map(sqlText);
  const langSql = langs.length
    ? `ARRAY[${langs.map((l) => `'${l}'`).join(",")}]::text[]`
    : `'{}'::text[]`;
  const phone = d.phone ? `'${sqlText(d.phone)}'` : "NULL";
  const license = d.licenseNo ? `'${sqlText(d.licenseNo)}'` : "NULL";
  const notes = d.notes ? `'${sqlText(d.notes)}'` : "NULL";
  const preferred = d.preferred === true;

  const rows = (await queryRaw(
    `INSERT INTO v2.agency_guides (
       agency_org_id, full_name, phone, license_no, languages, preferred, notes, status
     ) VALUES (
       '${safeOrg}'::uuid,
       '${sqlText(d.fullName)}',
       ${phone},
       ${license},
       ${langSql},
       ${preferred},
       ${notes},
       'active'
     )
     RETURNING id::text AS id, full_name, license_no, languages, phone, preferred, status, notes`,
  )) as GuideRow[];

  const guide = rows[0];
  if (!guide) return { ok: false, error: "Insert failed", code: "DB" };
  ctx.audit({
    action: "agency.guide.create",
    entityType: "agency_guide",
    entityId: guide.id,
  });
  return { ok: true, data: { guide: mapGuide(guide) } };
});

registerCommand("agency.guide.update", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "guides.write"));
  if (denied) return denied;
  let orgId: string;
  try {
    orgId = agencyOrgIdFromActor(ctx.actor);
  } catch {
    return { ok: false, error: "No agency organisation on session", code: "NO_AGENCY_ORG" };
  }
  const parsed = z
    .object({
      id: z.string().uuid(),
      fullName: z.string().trim().min(1).max(200).optional(),
      phone: z.string().trim().max(40).optional().nullable(),
      licenseNo: z.string().trim().max(80).optional().nullable(),
      languages: z.array(z.string().trim().min(1)).max(12).optional(),
      preferred: z.boolean().optional(),
      notes: z.string().trim().max(500).optional().nullable(),
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid guide update", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(orgId);
  const safeId = sqlUuid(parsed.data.id);
  if (!safeOrg || !safeId) {
    return { ok: false, error: "Invalid id", code: "VALIDATION" };
  }

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const sets: string[] = ["updated_at = now()"];
  const d = parsed.data;
  if (d.fullName != null) sets.push(`full_name = '${sqlText(d.fullName)}'`);
  if (d.phone !== undefined) {
    sets.push(d.phone ? `phone = '${sqlText(d.phone)}'` : "phone = NULL");
  }
  if (d.licenseNo !== undefined) {
    sets.push(
      d.licenseNo ? `license_no = '${sqlText(d.licenseNo)}'` : "license_no = NULL",
    );
  }
  if (d.languages) {
    const langs = d.languages.map(sqlText);
    sets.push(
      langs.length
        ? `languages = ARRAY[${langs.map((l) => `'${l}'`).join(",")}]::text[]`
        : `languages = '{}'::text[]`,
    );
  }
  if (d.preferred != null) sets.push(`preferred = ${d.preferred}`);
  if (d.notes !== undefined) {
    sets.push(d.notes ? `notes = '${sqlText(d.notes)}'` : "notes = NULL");
  }

  const rows = (await queryRaw(
    `UPDATE v2.agency_guides
     SET ${sets.join(", ")}
     WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     RETURNING id::text AS id, full_name, license_no, languages, phone, preferred, status, notes`,
  )) as GuideRow[];
  const guide = rows[0];
  if (!guide) return { ok: false, error: "Guide not found", code: "NOT_FOUND" };
  return { ok: true, data: { guide: mapGuide(guide) } };
});

registerCommand("agency.guide.setStatus", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "guides.write"));
  if (denied) return denied;
  let orgId: string;
  try {
    orgId = agencyOrgIdFromActor(ctx.actor);
  } catch {
    return { ok: false, error: "No agency organisation on session", code: "NO_AGENCY_ORG" };
  }
  const parsed = z
    .object({
      id: z.string().uuid(),
      status: z.enum(["active", "inactive"]),
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid status payload", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(orgId);
  const safeId = sqlUuid(parsed.data.id);
  if (!safeOrg || !safeId) {
    return { ok: false, error: "Invalid id", code: "VALIDATION" };
  }
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const rows = (await queryRaw(
    `UPDATE v2.agency_guides
     SET status = '${parsed.data.status}', updated_at = now()
     WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     RETURNING id::text AS id, full_name, license_no, languages, phone, preferred, status, notes`,
  )) as GuideRow[];
  const guide = rows[0];
  if (!guide) return { ok: false, error: "Guide not found", code: "NOT_FOUND" };
  return { ok: true, data: { guide: mapGuide(guide) } };
});
