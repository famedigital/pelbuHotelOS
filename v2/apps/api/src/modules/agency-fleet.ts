/**
 * M04 — agency.driver.* + agency.vehicle.* commands
 */
import {
  agencyOrgIdFromActor,
  permission,
  sortAgencyFleet,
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

type DriverRow = {
  id: string;
  full_name: string;
  phone: string | null;
  license_no: string | null;
  preferred: boolean;
  status: string;
  notes: string | null;
};

type VehicleRow = {
  id: string;
  plate: string;
  vehicle_type: string;
  seats: number;
  default_driver_id: string | null;
  preferred: boolean;
  status: string;
  rsta_expiry: string | null;
  insurance_expiry: string | null;
  notes: string | null;
};

function mapDriver(r: DriverRow) {
  return {
    id: r.id,
    fullName: r.full_name,
    phone: r.phone,
    licenseNo: r.license_no,
    preferred: r.preferred,
    status: r.status as "active" | "inactive",
    notes: r.notes,
  };
}

function mapVehicle(r: VehicleRow) {
  return {
    id: r.id,
    plate: r.plate,
    vehicleType: r.vehicle_type,
    seats: Number(r.seats),
    defaultDriverId: r.default_driver_id,
    preferred: r.preferred,
    status: r.status as "active" | "inactive",
    rstaExpiry: r.rsta_expiry,
    insuranceExpiry: r.insurance_expiry,
    notes: r.notes,
  };
}

async function requireOrg(actor: Parameters<typeof agencyOrgIdFromActor>[0]) {
  try {
    return { ok: true as const, orgId: agencyOrgIdFromActor(actor) };
  } catch {
    return {
      ok: false as const,
      error: { ok: false as const, error: "No agency organisation on session", code: "NO_AGENCY_ORG" },
    };
  }
}

registerCommand("agency.driver.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "fleet.read"));
  if (denied) return denied;
  const org = await requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const safe = sqlUuid(org.orgId);
  if (!safe) return { ok: false, error: "Invalid org", code: "VALIDATION" };
  const input = z
    .object({ includeInactive: z.boolean().optional() })
    .safeParse(raw ?? {});
  const includeInactive = input.success && input.data.includeInactive === true;

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const rows = (await queryRaw(
    `SELECT id::text AS id, full_name, phone, license_no, preferred, status, notes
     FROM v2.agency_drivers
     WHERE agency_org_id = '${safe}'::uuid
       ${includeInactive ? "" : "AND status = 'active'"}
     ORDER BY preferred DESC, full_name ASC`,
  )) as DriverRow[];

  const drivers = sortAgencyFleet(
    rows.map((r) => ({
      preferred: Boolean(r.preferred),
      label: r.full_name,
      status: r.status,
      driver: mapDriver(r),
    })),
  ).map((x) => x.driver);

  return { ok: true, data: { drivers } };
});

registerCommand("agency.driver.create", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "fleet.write"));
  if (denied) return denied;
  const org = await requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      fullName: z.string().trim().min(1).max(200),
      phone: z.string().trim().max(40).optional().nullable(),
      licenseNo: z.string().trim().max(80).optional().nullable(),
      preferred: z.boolean().optional(),
      notes: z.string().trim().max(500).optional().nullable(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid driver payload", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
  if (!safeOrg) return { ok: false, error: "Invalid org", code: "VALIDATION" };

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const d = parsed.data;
  const phone = d.phone ? `'${sqlText(d.phone)}'` : "NULL";
  const license = d.licenseNo ? `'${sqlText(d.licenseNo)}'` : "NULL";
  const notes = d.notes ? `'${sqlText(d.notes)}'` : "NULL";

  const rows = (await queryRaw(
    `INSERT INTO v2.agency_drivers (
       agency_org_id, full_name, phone, license_no, preferred, notes, status
     ) VALUES (
       '${safeOrg}'::uuid,
       '${sqlText(d.fullName)}',
       ${phone},
       ${license},
       ${d.preferred === true},
       ${notes},
       'active'
     )
     RETURNING id::text AS id, full_name, phone, license_no, preferred, status, notes`,
  )) as DriverRow[];

  const driver = rows[0];
  if (!driver) return { ok: false, error: "Insert failed", code: "DB" };
  ctx.audit({
    action: "agency.driver.create",
    entityType: "agency_driver",
    entityId: driver.id,
  });
  return { ok: true, data: { driver: mapDriver(driver) } };
});

registerCommand("agency.driver.update", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "fleet.write"));
  if (denied) return denied;
  const org = await requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      id: z.string().uuid(),
      fullName: z.string().trim().min(1).max(200).optional(),
      phone: z.string().trim().max(40).optional().nullable(),
      licenseNo: z.string().trim().max(80).optional().nullable(),
      preferred: z.boolean().optional(),
      notes: z.string().trim().max(500).optional().nullable(),
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid driver update", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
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
  if (d.preferred != null) sets.push(`preferred = ${d.preferred}`);
  if (d.notes !== undefined) {
    sets.push(d.notes ? `notes = '${sqlText(d.notes)}'` : "notes = NULL");
  }

  const rows = (await queryRaw(
    `UPDATE v2.agency_drivers
     SET ${sets.join(", ")}
     WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     RETURNING id::text AS id, full_name, phone, license_no, preferred, status, notes`,
  )) as DriverRow[];
  const driver = rows[0];
  if (!driver) return { ok: false, error: "Driver not found", code: "NOT_FOUND" };
  return { ok: true, data: { driver: mapDriver(driver) } };
});

registerCommand("agency.driver.setStatus", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "fleet.write"));
  if (denied) return denied;
  const org = await requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      id: z.string().uuid(),
      status: z.enum(["active", "inactive"]),
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid status payload", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
  const safeId = sqlUuid(parsed.data.id);
  if (!safeOrg || !safeId) {
    return { ok: false, error: "Invalid id", code: "VALIDATION" };
  }
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const rows = (await queryRaw(
    `UPDATE v2.agency_drivers
     SET status = '${parsed.data.status}', updated_at = now()
     WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     RETURNING id::text AS id, full_name, phone, license_no, preferred, status, notes`,
  )) as DriverRow[];
  const driver = rows[0];
  if (!driver) return { ok: false, error: "Driver not found", code: "NOT_FOUND" };
  return { ok: true, data: { driver: mapDriver(driver) } };
});

registerCommand("agency.vehicle.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "fleet.read"));
  if (denied) return denied;
  const org = await requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const safe = sqlUuid(org.orgId);
  if (!safe) return { ok: false, error: "Invalid org", code: "VALIDATION" };
  const input = z
    .object({ includeInactive: z.boolean().optional() })
    .safeParse(raw ?? {});
  const includeInactive = input.success && input.data.includeInactive === true;

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const rows = (await queryRaw(
    `SELECT id::text AS id, plate, vehicle_type, seats,
            default_driver_id::text AS default_driver_id,
            preferred, status,
            rsta_expiry::text AS rsta_expiry,
            insurance_expiry::text AS insurance_expiry,
            notes
     FROM v2.agency_vehicles
     WHERE agency_org_id = '${safe}'::uuid
       ${includeInactive ? "" : "AND status = 'active'"}
     ORDER BY preferred DESC, plate ASC`,
  )) as VehicleRow[];

  const vehicles = sortAgencyFleet(
    rows.map((r) => ({
      preferred: Boolean(r.preferred),
      label: r.plate,
      status: r.status,
      vehicle: mapVehicle(r),
    })),
  ).map((x) => x.vehicle);

  return { ok: true, data: { vehicles } };
});

registerCommand("agency.vehicle.create", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "fleet.write"));
  if (denied) return denied;
  const org = await requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      plate: z.string().trim().min(2).max(32),
      vehicleType: z.string().trim().min(1).max(40).optional(),
      seats: z.number().int().min(1).max(60).optional(),
      defaultDriverId: z.string().uuid().optional().nullable(),
      preferred: z.boolean().optional(),
      notes: z.string().trim().max(500).optional().nullable(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid vehicle payload", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
  if (!safeOrg) return { ok: false, error: "Invalid org", code: "VALIDATION" };

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const d = parsed.data;
  let driverSql = "NULL";
  if (d.defaultDriverId) {
    const safeDriver = sqlUuid(d.defaultDriverId);
    if (!safeDriver) return { ok: false, error: "Invalid driver", code: "VALIDATION" };
    const owned = (await queryRaw(
      `SELECT 1 FROM v2.agency_drivers
       WHERE id = '${safeDriver}'::uuid AND agency_org_id = '${safeOrg}'::uuid
       LIMIT 1`,
    )) as unknown[];
    if (!owned.length) {
      return { ok: false, error: "Driver not in this organisation", code: "NOT_FOUND" };
    }
    driverSql = `'${safeDriver}'::uuid`;
  }

  const notes = d.notes ? `'${sqlText(d.notes)}'` : "NULL";
  const vType = sqlText(d.vehicleType ?? "suv");
  const seats = d.seats ?? 7;

  try {
    const rows = (await queryRaw(
      `INSERT INTO v2.agency_vehicles (
         agency_org_id, plate, vehicle_type, seats, default_driver_id, preferred, notes, status
       ) VALUES (
         '${safeOrg}'::uuid,
         '${sqlText(d.plate)}',
         '${vType}',
         ${seats},
         ${driverSql},
         ${d.preferred === true},
         ${notes},
         'active'
       )
       RETURNING id::text AS id, plate, vehicle_type, seats,
                 default_driver_id::text AS default_driver_id,
                 preferred, status,
                 rsta_expiry::text AS rsta_expiry,
                 insurance_expiry::text AS insurance_expiry,
                 notes`,
    )) as VehicleRow[];

    const vehicle = rows[0];
    if (!vehicle) return { ok: false, error: "Insert failed", code: "DB" };
    ctx.audit({
      action: "agency.vehicle.create",
      entityType: "agency_vehicle",
      entityId: vehicle.id,
    });
    return { ok: true, data: { vehicle: mapVehicle(vehicle) } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("unique") || msg.includes("duplicate")) {
      return { ok: false, error: "Plate already exists for this organisation", code: "CONFLICT" };
    }
    console.error("[agency.vehicle.create]", msg);
    return { ok: false, error: "Vehicle create failed", code: "DB" };
  }
});

registerCommand("agency.vehicle.update", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "fleet.write"));
  if (denied) return denied;
  const org = await requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      id: z.string().uuid(),
      plate: z.string().trim().min(2).max(32).optional(),
      vehicleType: z.string().trim().min(1).max(40).optional(),
      seats: z.number().int().min(1).max(60).optional(),
      defaultDriverId: z.string().uuid().optional().nullable(),
      preferred: z.boolean().optional(),
      notes: z.string().trim().max(500).optional().nullable(),
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid vehicle update", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
  const safeId = sqlUuid(parsed.data.id);
  if (!safeOrg || !safeId) {
    return { ok: false, error: "Invalid id", code: "VALIDATION" };
  }

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const sets: string[] = ["updated_at = now()"];
  const d = parsed.data;
  if (d.plate != null) sets.push(`plate = '${sqlText(d.plate)}'`);
  if (d.vehicleType != null) sets.push(`vehicle_type = '${sqlText(d.vehicleType)}'`);
  if (d.seats != null) sets.push(`seats = ${d.seats}`);
  if (d.preferred != null) sets.push(`preferred = ${d.preferred}`);
  if (d.notes !== undefined) {
    sets.push(d.notes ? `notes = '${sqlText(d.notes)}'` : "notes = NULL");
  }
  if (d.defaultDriverId !== undefined) {
    if (d.defaultDriverId === null) {
      sets.push("default_driver_id = NULL");
    } else {
      const safeDriver = sqlUuid(d.defaultDriverId);
      if (!safeDriver) return { ok: false, error: "Invalid driver", code: "VALIDATION" };
      const owned = (await queryRaw(
        `SELECT 1 FROM v2.agency_drivers
         WHERE id = '${safeDriver}'::uuid AND agency_org_id = '${safeOrg}'::uuid
         LIMIT 1`,
      )) as unknown[];
      if (!owned.length) {
        return { ok: false, error: "Driver not in this organisation", code: "NOT_FOUND" };
      }
      sets.push(`default_driver_id = '${safeDriver}'::uuid`);
    }
  }

  try {
    const rows = (await queryRaw(
      `UPDATE v2.agency_vehicles
       SET ${sets.join(", ")}
       WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
       RETURNING id::text AS id, plate, vehicle_type, seats,
                 default_driver_id::text AS default_driver_id,
                 preferred, status,
                 rsta_expiry::text AS rsta_expiry,
                 insurance_expiry::text AS insurance_expiry,
                 notes`,
    )) as VehicleRow[];
    const vehicle = rows[0];
    if (!vehicle) return { ok: false, error: "Vehicle not found", code: "NOT_FOUND" };
    return { ok: true, data: { vehicle: mapVehicle(vehicle) } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("unique") || msg.includes("duplicate")) {
      return { ok: false, error: "Plate already exists for this organisation", code: "CONFLICT" };
    }
    console.error("[agency.vehicle.update]", msg);
    return { ok: false, error: "Vehicle update failed", code: "DB" };
  }
});

registerCommand("agency.vehicle.setStatus", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "fleet.write"));
  if (denied) return denied;
  const org = await requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      id: z.string().uuid(),
      status: z.enum(["active", "inactive"]),
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid status payload", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
  const safeId = sqlUuid(parsed.data.id);
  if (!safeOrg || !safeId) {
    return { ok: false, error: "Invalid id", code: "VALIDATION" };
  }
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const rows = (await queryRaw(
    `UPDATE v2.agency_vehicles
     SET status = '${parsed.data.status}', updated_at = now()
     WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     RETURNING id::text AS id, plate, vehicle_type, seats,
               default_driver_id::text AS default_driver_id,
               preferred, status,
               rsta_expiry::text AS rsta_expiry,
               insurance_expiry::text AS insurance_expiry,
               notes`,
  )) as VehicleRow[];
  const vehicle = rows[0];
  if (!vehicle) return { ok: false, error: "Vehicle not found", code: "NOT_FOUND" };
  return { ok: true, data: { vehicle: mapVehicle(vehicle) } };
});
