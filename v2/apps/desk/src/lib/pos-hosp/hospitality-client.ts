/**
 * Restaurant Counter client — same surface as GoKora hospitality-client, backed by
 * Hotel OS `hosp.*` commands. Money calls never use the offline buffer (fail closed).
 */
import { newIdempotencyKey, runCommandRaw } from "../api";
import { deriveTableStage, type TableStage } from "./table-stage";
export type { TableStage };

export type HospLineStatus = "pending" | "approved" | "rejected" | "cancelled" | "voided" | "changed";

export type FloorTableDto = {
  id: string;
  name: string;
  seats: number;
  area?: string;
  status: string;
  qrToken: string | null;
  checkId: string | null;
  dueNu: number;
  pendingCount: number;
  unfiredCount: number;
  openedAt: string | null;
  elapsedSec: number;
  serviceCall?: { kind: "waiter" | "water"; at: number } | null;
};

export type FloorMenuDto = {
  id: string;
  name: string;
  nameDz: string;
  priceNu: number;
  available: boolean;
  sellOnline: boolean;
  station: string;
  category: string;
  imageUrl: string | null;
};

export type FloorCheckLineDto = {
  id: string;
  name: string;
  qty: number;
  priceNu: number;
  firedQty: number;
  note: string;
  menuItemId: string | null;
  lineStatus: HospLineStatus;
  station: string;
};

export type FloorCheckDto = {
  id: string;
  tableId: string | null;
  tableName: string;
  channel: "dine-in" | "takeaway" | "delivery";
  covers: number;
  servicePct: number;
  netNu: number;
  scNu: number;
  gstNu: number;
  dueNu: number;
  bookingId: string | null;
  openedAt: string;
  lines: FloorCheckLineDto[];
};

export type FloorDto = {
  ok: true;
  shopName: string;
  paidToday: number;
  tables: FloorTableDto[];
  menu: FloorMenuDto[];
  openChecks: FloorCheckDto[];
};

export type FireSlipDto = {
  kind: "kot" | "bot";
  station: string;
  tableName: string;
  kotNo: string;
  items: Array<{ name: string; qty: number; note?: string }>;
  shopName?: string;
  orderSource?: "counter" | "qr" | "takeaway" | "delivery";
  reprint?: boolean;
  tag?: "VOID";
};

export type FiredLineDto = { lineId: string; menuItemId: string | null; qty: number };

export type HospitalityPartyDto = {
  id: string;
  name: string;
  mobile: string;
  outstandingNu: number;
};

type Fail = { ok: false; error: string };

function propertyInput(propertyId: string, extra: Record<string, unknown> = {}) {
  return { propertyId, ...extra };
}

export async function pullFloor(propertyId: string): Promise<FloorDto | Fail> {
  const r = await runCommandRaw<Omit<FloorDto, "ok">>("hosp.floor", propertyInput(propertyId));
  if (!r.ok) return r;
  return { ok: true, ...r.data };
}

export async function pullFloorPulse(
  propertyId: string,
): Promise<{ ok: true; pulse: string; pendingTotal: number } | (Fail & { status?: number })> {
  const r = await runCommandRaw<{ pulse: string; pendingTotal: number }>(
    "hosp.pulse",
    propertyInput(propertyId),
  );
  if (!r.ok) return { ok: false, error: r.error, status: /unauth|401/i.test(r.error) ? 401 : undefined };
  return { ok: true, pulse: r.data.pulse, pendingTotal: r.data.pendingTotal };
}

export async function openCheck(
  propertyId: string,
  input: { tableId?: string; channel?: "dine-in" | "takeaway" | "delivery"; covers?: number; bookingId?: string },
): Promise<{ ok: true; checkId: string } | Fail> {
  const r = await runCommandRaw<{ checkId: string }>(
    "hosp.openCheck",
    propertyInput(propertyId, {
      tableId: input.tableId ?? null,
      channel: input.channel ?? "dine-in",
      covers: input.covers ?? 1,
      bookingId: input.bookingId ?? null,
      idempotencyKey: newIdempotencyKey(),
    }),
  );
  if (!r.ok) return r;
  return { ok: true, checkId: r.data.checkId };
}

export async function addDish(
  propertyId: string,
  checkId: string,
  input: { menuItemId: string; qty?: number; note?: string; idempotencyKey: string },
): Promise<{ ok: true; lineId: string } | Fail> {
  const r = await runCommandRaw<{ lineId: string }>(
    "hosp.addLine",
    propertyInput(propertyId, {
      checkId,
      menuItemId: input.menuItemId,
      qty: input.qty ?? 1,
      note: input.note ?? "",
      idempotencyKey: input.idempotencyKey,
    }),
  );
  if (!r.ok) return r;
  return { ok: true, lineId: r.data.lineId };
}

export async function changeCheckLineApi(
  propertyId: string,
  checkId: string,
  lineId: string,
  input: { menuItemId: string; qty?: number },
): Promise<{ ok: true; newLineId: string; printed: boolean } | Fail> {
  const r = await runCommandRaw<{ newLineId: string; printed: boolean }>(
    "hosp.changeLine",
    propertyInput(propertyId, {
      checkId,
      lineId,
      menuItemId: input.menuItemId,
      qty: input.qty ?? 1,
      idempotencyKey: newIdempotencyKey(),
    }),
  );
  if (!r.ok) return r;
  return { ok: true, newLineId: r.data.newLineId, printed: r.data.printed };
}

export async function fireCheckApi(
  propertyId: string,
  checkId: string,
): Promise<{ ok: true; jobIds: string[]; slips: FireSlipDto[]; fired: FiredLineDto[] } | Fail> {
  const r = await runCommandRaw<{ jobIds: string[]; slips: FireSlipDto[]; fired: FiredLineDto[] }>(
    "hosp.fire",
    propertyInput(propertyId, { checkId, idempotencyKey: newIdempotencyKey() }),
  );
  if (!r.ok) return r;
  return { ok: true, jobIds: r.data.jobIds, slips: r.data.slips, fired: r.data.fired };
}

export async function reprintKotApi(
  propertyId: string,
  checkId: string,
): Promise<{ ok: true; jobIds: string[]; slips: FireSlipDto[] } | Fail> {
  const r = await runCommandRaw<{ jobIds: string[]; slips: FireSlipDto[] }>(
    "hosp.reprintKot",
    propertyInput(propertyId, { checkId, idempotencyKey: newIdempotencyKey() }),
  );
  if (!r.ok) return r;
  return { ok: true, jobIds: r.data.jobIds, slips: r.data.slips };
}

export async function clearUnfiredCheckApi(
  propertyId: string,
  checkId: string,
): Promise<{ ok: true } | Fail> {
  const r = await runCommandRaw<{ checkId: string }>(
    "hosp.clear",
    propertyInput(propertyId, { checkId, idempotencyKey: newIdempotencyKey() }),
  );
  return r.ok ? { ok: true } : r;
}

export async function moveCheckToTableApi(
  propertyId: string,
  checkId: string,
  toTableId: string,
): Promise<{ ok: true; tableId: string; tableName: string } | Fail> {
  const r = await runCommandRaw<{ tableId: string; tableName: string }>(
    "hosp.moveTable",
    propertyInput(propertyId, { checkId, toTableId, idempotencyKey: newIdempotencyKey() }),
  );
  if (!r.ok) return r;
  return { ok: true, tableId: r.data.tableId, tableName: r.data.tableName };
}

export async function cancelCheckLineApi(
  propertyId: string,
  checkId: string,
  lineId: string,
): Promise<{ ok: true } | Fail> {
  const r = await runCommandRaw<{ lineId: string }>(
    "hosp.cancelLine",
    propertyInput(propertyId, { checkId, lineId, idempotencyKey: newIdempotencyKey() }),
  );
  return r.ok ? { ok: true } : r;
}

export async function voidCheckLineApi(
  propertyId: string,
  checkId: string,
  lineId: string,
  ownerPin: string,
): Promise<{ ok: true; printed: boolean; slips: FireSlipDto[] } | Fail> {
  const r = await runCommandRaw<{ printed: boolean; slips: FireSlipDto[] }>(
    "hosp.voidLine",
    propertyInput(propertyId, { checkId, lineId, ownerPin, idempotencyKey: newIdempotencyKey() }),
  );
  if (!r.ok) return r;
  return { ok: true, printed: r.data.printed, slips: r.data.slips };
}

export async function reviewPendingApi(
  propertyId: string,
  checkId: string,
  approvals: Array<{ lineId: string; decision: "approve" | "reject" }>,
): Promise<{ ok: true; autoRejected: string[] } | Fail> {
  const r = await runCommandRaw<{ autoRejected: string[] }>(
    "hosp.review",
    propertyInput(propertyId, { checkId, approvals, idempotencyKey: newIdempotencyKey() }),
  );
  if (!r.ok) return r;
  return { ok: true, autoRejected: r.data.autoRejected };
}

export async function ackTableServiceApi(
  propertyId: string,
  tableId: string,
): Promise<{ ok: true } | Fail> {
  const r = await runCommandRaw<{ tableId: string }>(
    "hosp.ackService",
    propertyInput(propertyId, { tableId }),
  );
  return r.ok ? { ok: true } : r;
}

export async function fetchHospitalityPartiesApi(
  propertyId: string,
): Promise<{ ok: true; parties: HospitalityPartyDto[] } | Fail> {
  const r = await runCommandRaw<{ parties: HospitalityPartyDto[] }>(
    "hosp.parties",
    propertyInput(propertyId),
  );
  if (!r.ok) return r;
  return { ok: true, parties: r.data.parties };
}

export type HospTenderMop = "cash" | "qr" | "card" | "credit" | "room" | "split";
export type HospTenderLegMop = "cash" | "qr" | "card" | "credit";

export type TenderCheckResult = {
  ok: true;
  checkId: string;
  invNo: string | null;
  dueNu: number;
  netNu: number;
  scNu: number;
  gstNu: number;
  changeNu: number;
  shopName: string;
  tableName: string;
  channel: string;
  legs: Array<{ tender: string; amount: number }>;
  lines: Array<{ name: string; qty: number; priceNu: number }>;
  folioId: string | null;
  replay: boolean;
};

export async function tenderCheckApi(
  propertyId: string,
  checkId: string,
  input: {
    mop: HospTenderMop;
    cashGivenNu?: number;
    journal?: string;
    partyName?: string;
    bookingId?: string;
    managerPin?: string;
    stockOverridePin?: string;
    splits?: Array<{ mop: HospTenderLegMop; amountNu: number; journal?: string }>;
    idempotencyKey: string;
  },
): Promise<TenderCheckResult | (Fail & { code?: string })> {
  const payload: Record<string, unknown> = {
    checkId,
    mop: input.mop,
    idempotencyKey: input.idempotencyKey,
  };
  if (input.cashGivenNu != null) payload.cashGivenNu = input.cashGivenNu;
  if (input.journal) payload.journal = input.journal;
  if (input.partyName) payload.partyName = input.partyName;
  if (input.bookingId) payload.bookingId = input.bookingId;
  if (input.managerPin) payload.managerPin = input.managerPin;
  if (input.stockOverridePin) payload.stockOverridePin = input.stockOverridePin;
  if (input.splits?.length) payload.splits = input.splits;
  const r = await runCommandRaw<Omit<TenderCheckResult, "ok">>(
    "hosp.tender",
    propertyInput(propertyId, payload),
  );
  if (!r.ok) return r;
  return { ok: true, ...r.data };
}

export function floorTablesToAmbient(tables: FloorTableDto[], openChecks: FloorCheckDto[] = []) {
  const checkByTable = new Map(openChecks.filter((c) => c.tableId).map((c) => [c.tableId!, c]));
  return tables.map((t) => {
    const check = checkByTable.get(t.id);
    const liveLines = (check?.lines ?? []).filter(
      (l) => l.lineStatus === "approved" || l.lineStatus === "pending",
    );
    const preview = liveLines.slice(0, 3).map((l) => ({ name: l.name, qty: l.qty }));
    const hasFired = (check?.lines ?? []).some((l) => l.firedQty > 0);
    const approvedUnfired = (check?.lines ?? []).filter(
      (l) => l.lineStatus === "approved" && l.qty > l.firedQty,
    ).length;
    const unfiredCount = check ? approvedUnfired : Number(t.unfiredCount) || 0;
    const stage = deriveTableStage({
      checkId: t.checkId,
      tableStatus: t.status,
      pendingCount: t.pendingCount,
      unfiredCount,
      hasFired,
      liveLineCount: liveLines.length,
    });
    const badge =
      stage === "qr"
        ? ("pending_qr" as const)
        : stage === "bill"
          ? ("bill_requested" as const)
          : t.checkId
            ? ("occupied" as const)
            : ("free" as const);
    return {
      id: t.id,
      label: t.name,
      area: t.area || "Floor",
      badge,
      stage,
      totalNu: t.checkId ? t.dueNu : undefined,
      checkId: t.checkId,
      unfiredCount,
      pendingCount: t.pendingCount,
      seats: t.seats,
      covers: check?.covers,
      elapsedSec: t.elapsedSec,
      dishes: preview,
      dishCount: liveLines.length,
      canClear: Boolean(t.checkId) && !hasFired,
      layoutX: null,
      layoutY: null,
      layoutW: 12,
      layoutH: 12,
      shape: "round" as const,
      serviceCall: t.serviceCall ?? null,
    };
  });
}
