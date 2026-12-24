/**
 * Phase 2/3 remaining Postgres commands:
 * suppliers, vault docs, DOT responses, ISR, BAFRA logs,
 * HR directory/rota/leave/payroll/devices/announcements.
 *
 * All queries are parameterized and scoped by property_id.
 */
import { queryParams, requireDb, withSqlTransaction } from "@hos-v2/db";
import { buildSalarySlip, permission } from "@hos-v2/domain";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";

function dbRequiredError() {
  return { ok: false as const, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
}

function staffUuid(id: string | undefined): string | null {
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

registerCommand("suppliers.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("purchases", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.suppliers WHERE property_id = $1::uuid AND active = true ORDER BY name ASC`,
    [input.propertyId],
  );
  return { ok: true, data: { suppliers: rows } };
});

registerCommand("suppliers.upsert", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      id: z.string().uuid().optional(),
      name: z.string().min(1).max(160),
      phone: z.string().max(40).nullable().optional(),
      email: z.string().max(160).nullable().optional(),
      tpn: z.string().max(40).nullable().optional(),
      address: z.string().max(240).nullable().optional(),
      category: z.string().max(40).nullable().optional(),
      paymentTermsDays: z.number().int().min(0).max(365).default(0),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("purchases", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const id = input.id ?? crypto.randomUUID();
  const rows = await queryParams(
    `INSERT INTO v2.suppliers
       (id, property_id, name, phone, email, tpn, address, category, payment_terms_days, updated_at)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       phone = EXCLUDED.phone,
       email = EXCLUDED.email,
       tpn = EXCLUDED.tpn,
       address = EXCLUDED.address,
       category = EXCLUDED.category,
       payment_terms_days = EXCLUDED.payment_terms_days,
       active = true,
       updated_at = now()
     RETURNING *`,
    [
      id,
      input.propertyId,
      input.name.trim(),
      input.phone ?? null,
      input.email ?? null,
      input.tpn ?? null,
      input.address ?? null,
      input.category ?? null,
      input.paymentTermsDays,
    ],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("compliance.docs.upsert", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      id: z.string().uuid().optional(),
      title: z.string().min(1).max(200),
      referenceNo: z.string().max(80).nullable().optional(),
      issuingAuthority: z.string().max(120).nullable().optional(),
      issuedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      fileUrl: z.string().min(1).max(500),
      notes: z.string().max(400).nullable().optional(),
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const id = input.id ?? crypto.randomUUID();
  const rows = await queryParams(
    `INSERT INTO v2.property_compliance_documents
       (id, property_id, title, reference_no, issuing_authority, issued_date, expiry_date, file_url, notes, uploaded_by_staff_id, updated_at)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::date, $7::date, $8, $9, $10::uuid, now())
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       reference_no = EXCLUDED.reference_no,
       issuing_authority = EXCLUDED.issuing_authority,
       issued_date = EXCLUDED.issued_date,
       expiry_date = EXCLUDED.expiry_date,
       file_url = EXCLUDED.file_url,
       notes = EXCLUDED.notes,
       updated_at = now()
     RETURNING *`,
    [
      id,
      input.propertyId,
      input.title.trim(),
      input.referenceNo ?? null,
      input.issuingAuthority ?? null,
      input.issuedDate ?? null,
      input.expiryDate ?? null,
      input.fileUrl.trim(),
      input.notes ?? null,
      staffUuid(ctx.actor.staffId),
    ],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("dot.assessments.responses.list", async (raw, ctx) => {
  const input = z
    .object({ propertyId: z.string().uuid(), assessmentId: z.string().uuid() })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.dot_assessment_responses
     WHERE property_id = $1::uuid AND assessment_id = $2::uuid
     ORDER BY criterion_code ASC`,
    [input.propertyId, input.assessmentId],
  );
  return { ok: true, data: { responses: rows } };
});

registerCommand("dot.assessments.responses.save", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      assessmentId: z.string().uuid(),
      criterionCode: z.string().min(1).max(64),
      met: z.boolean().nullable().optional(),
      qualityScore: z.number().int().min(1).max(5).nullable().optional(),
      remarks: z.string().max(400).nullable().optional(),
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const owned = await queryParams(
    `SELECT id FROM v2.dot_assessments WHERE id = $1::uuid AND property_id = $2::uuid LIMIT 1`,
    [input.assessmentId, input.propertyId],
  );
  if (!owned[0]) return { ok: false, error: "Assessment not found", code: "NOT_FOUND" };
  const rows = await queryParams(
    `INSERT INTO v2.dot_assessment_responses
       (property_id, assessment_id, criterion_code, met, quality_score, remarks, updated_by_staff_id, updated_at)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::uuid, now())
     ON CONFLICT (assessment_id, criterion_code) DO UPDATE SET
       met = EXCLUDED.met,
       quality_score = EXCLUDED.quality_score,
       remarks = EXCLUDED.remarks,
       updated_by_staff_id = EXCLUDED.updated_by_staff_id,
       updated_at = now()
     RETURNING *`,
    [
      input.propertyId,
      input.assessmentId,
      input.criterionCode,
      input.met ?? null,
      input.qualityScore ?? null,
      input.remarks ?? null,
      staffUuid(ctx.actor.staffId),
    ],
  );
  await queryParams(
    `UPDATE v2.dot_assessments SET status = 'in_progress', updated_at = now()
     WHERE id = $1::uuid AND property_id = $2::uuid AND status = 'draft'`,
    [input.assessmentId, input.propertyId],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("isr.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.hr_internal_service_rules WHERE property_id = $1::uuid ORDER BY created_at DESC`,
    [input.propertyId],
  );
  return { ok: true, data: { rules: rows } };
});

registerCommand("isr.upsert", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      versionLabel: z.string().min(1).max(40),
      contentJson: z.record(z.unknown()).default({}),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `INSERT INTO v2.hr_internal_service_rules
       (property_id, version_label, content_json, created_by_staff_id, updated_at)
     VALUES ($1::uuid, $2, $3::jsonb, $4::uuid, now())
     ON CONFLICT (property_id, version_label) DO UPDATE SET
       content_json = EXCLUDED.content_json,
       updated_at = now()
     RETURNING *`,
    [
      input.propertyId,
      input.versionLabel.trim(),
      JSON.stringify(input.contentJson),
      staffUuid(ctx.actor.staffId),
    ],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("isr.transition", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      id: z.string().uuid(),
      status: z.enum(["submitted", "approved", "active", "superseded"]),
      signedPdfUrl: z.string().max(500).nullable().optional(),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `UPDATE v2.hr_internal_service_rules
     SET status = $3,
         submitted_at = CASE WHEN $3 = 'submitted' THEN now() ELSE submitted_at END,
         approved_at = CASE WHEN $3 = 'approved' THEN now() ELSE approved_at END,
         activated_at = CASE WHEN $3 = 'active' THEN now() ELSE activated_at END,
         signed_pdf_url = COALESCE($4, signed_pdf_url),
         updated_at = now()
     WHERE id = $1::uuid AND property_id = $2::uuid
     RETURNING *`,
    [input.id, input.propertyId, input.status, input.signedPdfUrl ?? null],
  );
  if (!rows[0]) return { ok: false, error: "ISR version not found", code: "NOT_FOUND" };
  return { ok: true, data: rows[0] };
});

registerCommand("fnb.logs.list", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      kind: z.enum(["waste", "temp", "cleaning", "gas"]),
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const table =
    input.kind === "waste"
      ? "fnb_waste_log"
      : input.kind === "temp"
        ? "fnb_temp_log"
        : input.kind === "cleaning"
          ? "fnb_cleaning_log"
          : "fnb_gas_log";
  const rows = await queryParams(
    `SELECT * FROM v2.${table} WHERE property_id = $1::uuid ORDER BY 1 DESC LIMIT 200`,
    [input.propertyId],
  );
  return { ok: true, data: { kind: input.kind, rows } };
});

registerCommand("fnb.logs.create", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      kind: z.enum(["waste", "temp", "cleaning", "gas"]),
      payload: z.record(z.unknown()),
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const p = input.payload;
  const staffId = staffUuid(ctx.actor.staffId);
  if (input.kind === "waste") {
    const itemName = String(p.itemName ?? "").trim();
    const qty = Number(p.qty);
    if (!itemName || !(qty > 0)) return { ok: false, error: "itemName and qty required", code: "VALIDATION" };
    const rows = await queryParams(
      `INSERT INTO v2.fnb_waste_log (property_id, item_name, qty, uom, reason, estimated_cost, logged_by_staff_id)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::uuid) RETURNING *`,
      [input.propertyId, itemName, qty, String(p.uom ?? "kg"), p.reason ? String(p.reason) : null, Number(p.estimatedCost ?? 0), staffId],
    );
    return { ok: true, data: rows[0] };
  }
  if (input.kind === "temp") {
    const equipment = String(p.equipmentName ?? "").trim();
    const tempC = Number(p.tempC);
    if (!equipment || !Number.isFinite(tempC)) return { ok: false, error: "equipmentName and tempC required", code: "VALIDATION" };
    const rows = await queryParams(
      `INSERT INTO v2.fnb_temp_log (property_id, equipment_name, temp_c, in_range, corrective_action, logged_by_staff_id)
       VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid) RETURNING *`,
      [input.propertyId, equipment, tempC, Boolean(p.inRange ?? true), p.correctiveAction ? String(p.correctiveAction) : null, staffId],
    );
    return { ok: true, data: rows[0] };
  }
  if (input.kind === "cleaning") {
    const area = String(p.area ?? "").trim();
    if (!area) return { ok: false, error: "area required", code: "VALIDATION" };
    const rows = await queryParams(
      `INSERT INTO v2.fnb_cleaning_log (property_id, area, frequency, completed, notes, logged_by_staff_id)
       VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid) RETURNING *`,
      [input.propertyId, area, String(p.frequency ?? "daily"), Boolean(p.completed ?? true), p.notes ? String(p.notes) : null, staffId],
    );
    return { ok: true, data: rows[0] };
  }
  const rows = await queryParams(
    `INSERT INTO v2.fnb_gas_log (property_id, cylinders_opened, cylinders_full, leak_check_ok, notes, logged_by_staff_id)
     VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid) RETURNING *`,
    [
      input.propertyId,
      Number(p.cylindersOpened ?? 0),
      Number(p.cylindersFull ?? 0),
      Boolean(p.leakCheckOk ?? true),
      p.notes ? String(p.notes) : null,
      staffId,
    ],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("hr.directory.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) {
    const staff = store.staff
      .filter((s) => s.propertyId === input.propertyId)
      .map((s) => ({
        id: s.id,
        property_id: s.propertyId,
        display_name: s.displayName,
        role: s.role,
        desk_role: s.role,
        active: s.active,
        employee_code: null,
        department: null,
        designation: null,
        phone: null,
        email: null,
        join_date: null,
        employment_status: s.active ? "active" : "inactive",
        pf_pct: null,
        health_contrib_pct: null,
        restrict_to_shift: false,
        pin_set: s.pinSet,
        pin_reset_required: !s.pinSet,
        can_login: true,
      }));
    return { ok: true, data: { staff } };
  }
  const rows = await queryParams(
    `SELECT s.id, s.property_id, s.display_name, s.role, s.desk_role, s.active, s.employee_code,
            s.department, s.designation, s.phone, s.email, s.join_date, s.employment_status,
            s.pf_pct, s.health_contrib_pct, s.restrict_to_shift,
            (s.pin_hash IS NOT NULL) AS pin_set, s.pin_reset_required, s.can_login
     FROM v2.staff s
     WHERE s.property_id = $1::uuid
     ORDER BY s.display_name ASC`,
    [input.propertyId],
  );
  return { ok: true, data: { staff: rows } };
});

registerCommand("hr.shifts.list", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.staff_shifts
     WHERE property_id = $1::uuid AND shift_date BETWEEN $2::date AND $3::date
     ORDER BY shift_date ASC, start_time ASC`,
    [input.propertyId, input.from, input.to],
  );
  return { ok: true, data: { shifts: rows } };
});

registerCommand("hr.shifts.upsert", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      staffId: z.string().uuid(),
      shiftDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().regex(/^\d{2}:\d{2}/),
      endTime: z.string().regex(/^\d{2}:\d{2}/),
      outlet: z.string().max(40).nullable().optional(),
      shiftLabel: z.string().max(40).nullable().optional(),
      published: z.boolean().default(false),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `INSERT INTO v2.staff_shifts
       (property_id, staff_id, shift_date, start_time, end_time, outlet, shift_label, published)
     VALUES ($1::uuid, $2::uuid, $3::date, $4::time, $5::time, $6, $7, $8)
     ON CONFLICT (property_id, staff_id, shift_date, start_time) DO UPDATE SET
       end_time = EXCLUDED.end_time,
       outlet = EXCLUDED.outlet,
       shift_label = EXCLUDED.shift_label,
       published = EXCLUDED.published
     RETURNING *`,
    [
      input.propertyId,
      input.staffId,
      input.shiftDate,
      input.startTime,
      input.endTime,
      input.outlet ?? null,
      input.shiftLabel ?? null,
      input.published,
    ],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("hr.shifts.publishWeek", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams<{ id: string }>(
    `UPDATE v2.staff_shifts SET published = true
     WHERE property_id = $1::uuid AND shift_date BETWEEN $2::date AND $3::date
     RETURNING id`,
    [input.propertyId, input.from, input.to],
  );
  return { ok: true, data: { published: rows.length } };
});

registerCommand("hr.leave.decide", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      leaveId: z.string().uuid(),
      decision: z.enum(["approved", "rejected"]),
      reviewNote: z.string().max(300).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const result = await withSqlTransaction(async (tx) => {
    const rows = await tx<{
      id: string;
      staff_id: string;
      leave_type: string;
      days: string | number;
      status: string;
    }>(
      `SELECT id, staff_id, leave_type, days, status
       FROM v2.staff_leave
       WHERE id = $1::uuid AND property_id = $2::uuid
       FOR UPDATE`,
      [input.leaveId, input.propertyId],
    );
    const leave = rows[0];
    if (!leave) return { ok: false as const, error: "Leave request not found", code: "NOT_FOUND" };
    if (leave.status !== "pending" && leave.status !== "supervisor_approved") {
      return { ok: false as const, error: `Leave already ${leave.status}`, code: "CONFLICT" };
    }
    await tx(
      `UPDATE v2.staff_leave
       SET status = $3, reviewed_by_staff_id = $4::uuid, reviewed_at = now(), review_note = $5
       WHERE id = $1::uuid AND property_id = $2::uuid`,
      [input.leaveId, input.propertyId, input.decision, staffUuid(ctx.actor.staffId), input.reviewNote ?? null],
    );
    if (input.decision === "approved") {
      await tx(
        `INSERT INTO v2.hr_leave_ledger (property_id, staff_id, leave_type, delta_days, ref_type, ref_id, note)
         VALUES ($1::uuid, $2::uuid, $3, $4, 'staff_leave', $5::uuid, $6)`,
        [
          input.propertyId,
          leave.staff_id,
          leave.leave_type,
          -Number(leave.days),
          leave.id,
          input.idempotencyKey,
        ],
      );
    }
    return { ok: true as const, data: { id: leave.id, status: input.decision } };
  });
  return result;
});

registerCommand("hr.leave.decideBatch", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      leaveIds: z.array(z.string().uuid()).min(1).max(40),
      decision: z.enum(["approved", "rejected"]),
      reviewNote: z.string().max(300).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const uniqueIds = [...new Set(input.leaveIds)];
  const result = await withSqlTransaction(async (tx) => {
    const decided: Array<{ id: string; status: string }> = [];
    for (const leaveId of uniqueIds) {
      const rows = await tx<{
        id: string;
        staff_id: string;
        leave_type: string;
        days: string | number;
        status: string;
      }>(
        `SELECT id, staff_id, leave_type, days, status
         FROM v2.staff_leave
         WHERE id = $1::uuid AND property_id = $2::uuid
         FOR UPDATE`,
        [leaveId, input.propertyId],
      );
      const leave = rows[0];
      if (!leave) {
        return { ok: false as const, error: "Leave request not found", code: "NOT_FOUND" };
      }
      if (leave.status !== "pending" && leave.status !== "supervisor_approved") {
        return {
          ok: false as const,
          error: `Leave already ${leave.status}`,
          code: "CONFLICT",
        };
      }
      await tx(
        `UPDATE v2.staff_leave
         SET status = $3, reviewed_by_staff_id = $4::uuid, reviewed_at = now(), review_note = $5
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [leaveId, input.propertyId, input.decision, staffUuid(ctx.actor.staffId), input.reviewNote ?? null],
      );
      if (input.decision === "approved") {
        await tx(
          `INSERT INTO v2.hr_leave_ledger (property_id, staff_id, leave_type, delta_days, ref_type, ref_id, note)
           VALUES ($1::uuid, $2::uuid, $3, $4, 'staff_leave', $5::uuid, $6)`,
          [
            input.propertyId,
            leave.staff_id,
            leave.leave_type,
            -Number(leave.days),
            leave.id,
            `${input.idempotencyKey}:${leave.id}`,
          ],
        );
      }
      decided.push({ id: leave.id, status: input.decision });
    }
    return { ok: true as const, data: { decided, count: decided.length } };
  });
  return result;
});

registerCommand("hr.announcements.create", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      title: z.string().min(1).max(160),
      body: z.string().min(1).max(4000),
      requireAck: z.boolean().default(false),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams<{ id: string }>(
    `INSERT INTO v2.hr_announcements (property_id, title, body, require_ack, created_by_staff_id)
     VALUES ($1::uuid, $2, $3, $4, $5::uuid)
     RETURNING *`,
    [input.propertyId, input.title.trim(), input.body.trim(), input.requireAck, staffUuid(ctx.actor.staffId)],
  );
  const announcement = rows[0];
  if (announcement) {
    await queryParams(
      `INSERT INTO v2.hr_announcement_recipients (announcement_id, property_id, staff_id)
       SELECT $1::uuid, $2::uuid, id FROM v2.staff WHERE property_id = $2::uuid AND active = true
       ON CONFLICT DO NOTHING`,
      [announcement.id, input.propertyId],
    );
  }
  return { ok: true, data: announcement };
});

registerCommand("hr.devices.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT id, property_id, device_sn, label, vendor, active, last_seen_at
     FROM v2.attendance_devices WHERE property_id = $1::uuid ORDER BY label ASC`,
    [input.propertyId],
  );
  return { ok: true, data: { devices: rows } };
});

registerCommand("hr.devices.upsert", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      deviceSn: z.string().min(1).max(80),
      label: z.string().min(1).max(80),
      vendor: z.enum(["zkteco", "webhook", "kiosk"]).default("zkteco"),
      active: z.boolean().default(true),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `INSERT INTO v2.attendance_devices (property_id, device_sn, label, vendor, active)
     VALUES ($1::uuid, $2, $3, $4, $5)
     ON CONFLICT (device_sn) DO UPDATE SET
       property_id = EXCLUDED.property_id,
       label = EXCLUDED.label,
       vendor = EXCLUDED.vendor,
       active = EXCLUDED.active
     RETURNING id, property_id, device_sn, label, vendor, active, last_seen_at`,
    [input.propertyId, input.deviceSn.trim(), input.label.trim(), input.vendor, input.active],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("payroll.runs.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT r.*, p.period_ym
     FROM v2.payroll_runs r
     JOIN v2.payroll_periods p ON p.id = r.period_id
     WHERE r.property_id = $1::uuid
     ORDER BY r.created_at DESC
     LIMIT 50`,
    [input.propertyId],
  );
  return { ok: true, data: { runs: rows } };
});

registerCommand("payroll.calculate", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      periodYm: z.string().regex(/^\d{4}-\d{2}$/),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();

  const [year, month] = input.periodYm.split("-").map(Number);
  const startDate = `${input.periodYm}-01`;
  const endDate = new Date(Date.UTC(year ?? 2026, month ?? 1, 0)).toISOString().slice(0, 10);

  const data = await withSqlTransaction(async (tx) => {
    const periods = await tx<{ id: string }>(
      `INSERT INTO v2.payroll_periods (property_id, period_ym, start_date, end_date)
       VALUES ($1::uuid, $2, $3::date, $4::date)
       ON CONFLICT (property_id, period_ym) DO UPDATE SET start_date = EXCLUDED.start_date
       RETURNING id`,
      [input.propertyId, input.periodYm, startDate, endDate],
    );
    const periodId = periods[0]!.id;
    const existing = await tx<{ id: string; status: string }>(
      `SELECT id, status FROM v2.payroll_runs
       WHERE property_id = $1::uuid AND period_id = $2::uuid
       ORDER BY created_at DESC LIMIT 1
       FOR UPDATE`,
      [input.propertyId, periodId],
    );
    if (existing[0]?.status === "finalized") {
      return { runId: existing[0].id, status: "finalized", idempotent: true };
    }
    const runId = existing[0]?.id ?? crypto.randomUUID();
    if (!existing[0]) {
      await tx(
        `INSERT INTO v2.payroll_runs (id, property_id, period_id, status)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'draft')`,
        [runId, input.propertyId, periodId],
      );
    }

    const staff = await tx<{
      id: string;
      display_name: string;
      pf_pct: string | number | null;
    }>(
      `SELECT id, display_name, pf_pct FROM v2.staff
       WHERE property_id = $1::uuid AND active = true AND COALESCE(employment_status, 'active') <> 'exited'`,
      [input.propertyId],
    );

    let totalGross = 0;
    let totalDed = 0;
    let totalNet = 0;
    for (const s of staff) {
      const comps = await tx<{ kind: string; amount_btn: string | number }>(
        `SELECT kind, amount_btn FROM v2.staff_pay_components
         WHERE property_id = $1::uuid AND staff_id = $2::uuid AND active = true`,
        [input.propertyId, s.id],
      );
      let basic = 0;
      let allowances = 0;
      let otherDed = 0;
      for (const c of comps) {
        const amt = Number(c.amount_btn) || 0;
        if (c.kind === "deduction") otherDed += amt;
        else if (basic === 0) basic += amt;
        else allowances += amt;
      }
      const punches = await tx<{ days: string | number }>(
        `SELECT COUNT(DISTINCT (punched_at AT TIME ZONE 'Asia/Thimphu')::date) AS days
         FROM v2.attendance_punches
         WHERE property_id = $1::uuid AND staff_id = $2::uuid
           AND (punched_at AT TIME ZONE 'Asia/Thimphu')::date BETWEEN $3::date AND $4::date`,
        [input.propertyId, s.id, startDate, endDate],
      );
      const slip = buildSalarySlip({
        basicBtn: basic,
        allowancesBtn: allowances,
        tipShareBtn: 0,
      });
      const gross = basic + allowances;
      const deductions = slip.nppfEmployeeBtn + otherDed;
      const net = slip.netPayBtn - otherDed;
      totalGross += gross;
      totalDed += deductions;
      totalNet += net;
      await tx(
        `INSERT INTO v2.payroll_run_items
           (property_id, run_id, staff_id, days_worked, gross_btn, pf_btn, health_btn, pit_btn, other_deductions_btn, net_btn, breakdown)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, 0, $8, $9, $10::jsonb)
         ON CONFLICT (run_id, staff_id) DO UPDATE SET
           days_worked = EXCLUDED.days_worked,
           gross_btn = EXCLUDED.gross_btn,
           pf_btn = EXCLUDED.pf_btn,
           health_btn = EXCLUDED.health_btn,
           other_deductions_btn = EXCLUDED.other_deductions_btn,
           net_btn = EXCLUDED.net_btn,
           breakdown = EXCLUDED.breakdown`,
        [
          input.propertyId,
          runId,
          s.id,
          Number(punches[0]?.days ?? 0),
          gross,
          slip.nppfEmployeeBtn,
          0,
          otherDed,
          net,
          JSON.stringify({ name: s.display_name, basic, allowances, nppf: slip.nppfEmployeeBtn }),
        ],
      );
    }
    await tx(
      `UPDATE v2.payroll_runs
       SET status = 'calculated', total_gross = $2, total_deductions = $3, total_net = $4, updated_at = now()
       WHERE id = $1::uuid AND property_id = $5::uuid AND status <> 'finalized'`,
      [runId, totalGross, totalDed, totalNet, input.propertyId],
    );
    return { runId, status: "calculated", totalGross, totalDed, totalNet, staffCount: staff.length };
  });
  return { ok: true, data };
});

registerCommand("payroll.finalize", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      runId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `UPDATE v2.payroll_runs
     SET status = 'finalized', finalized_by_staff_id = $3::uuid, finalized_at = now(), updated_at = now()
     WHERE id = $1::uuid AND property_id = $2::uuid AND status IN ('calculated', 'approved')
     RETURNING *`,
    [input.runId, input.propertyId, staffUuid(ctx.actor.staffId)],
  );
  if (!rows[0]) return { ok: false, error: "Run not ready to finalize", code: "CONFLICT" };
  return { ok: true, data: rows[0] };
});

registerCommand("payroll.items.list", async (raw, ctx) => {
  const input = z
    .object({ propertyId: z.string().uuid(), runId: z.string().uuid() })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("hr", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT i.*, s.display_name
     FROM v2.payroll_run_items i
     JOIN v2.staff s ON s.id = i.staff_id
     WHERE i.property_id = $1::uuid AND i.run_id = $2::uuid
     ORDER BY s.display_name ASC`,
    [input.propertyId, input.runId],
  );
  return { ok: true, data: { items: rows } };
});

registerCommand("inventory.movements.list", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      skuId: z.string().uuid().optional(),
      limit: z.number().int().min(1).max(500).default(100),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stock", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.stock_movements
     WHERE property_id = $1::uuid
       AND ($2::uuid IS NULL OR sku_id = $2::uuid)
     ORDER BY created_at DESC
     LIMIT $3`,
    [input.propertyId, input.skuId ?? null, input.limit],
  );
  return { ok: true, data: { movements: rows } };
});
