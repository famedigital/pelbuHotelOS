import {
  applySettlementPayment,
  assertNightAuditFiscalBoundary,
  buildGstSalesRows,
  chargeKindTaxPolicy,
  formatFiscalDocNo,
  permission,
  quoteNight,
  reissueAfterVoid,
  sequenceKindForFiscal,
  voidSealedFiscalDoc,
  type SealedFiscalDoc,
} from "@hos-v2/domain";
import {
  getDb,
  issueFiscalDocPersist,
  listFiscalDocsPersist,
  postChargePersist,
  postPaymentPersist,
  queryParams,
  requireDb,
  settleFiscalDocPersist,
  voidFiscalDocPersist,
  voidLineWithReversalPersist,
} from "@hos-v2/db";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
  type CommandContext,
  type CommandResult,
} from "../platform/command.js";
import { findReversalOf } from "../platform/folio-lines.js";
import { verifyManagerPinForProperty } from "./auth-pin.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";

/** Match rates.quoteNight — never default GST 5% when property has GST off. */
function propertyQuoteRates(propertyId: string) {
  const p = store.ensureDemoProperty(propertyId);
  return {
    gstRate: p.gstEnabled ? p.gstRate : 0,
    serviceChargeRate: p.scRate,
    gstApplicable: p.gstEnabled,
  };
}

/** Folio-line tax: property SC/GST rates, narrowed by the charge kind's policy. */
export function quoteLineNet(propertyId: string, absNet: number, kind = "room") {
  const rates = propertyQuoteRates(propertyId);
  const policy = chargeKindTaxPolicy(kind);
  return quoteNight(absNet, "net", {
    ...rates,
    scApplicable: policy.scApplicable,
    gstApplicable: rates.gstApplicable && policy.gstApplicable,
  });
}

/**
 * Void must reverse the posted legs. Re-quoting with default GST caused a
 * −280 Nu leak on Pelbu sheet-quote rooms (5600 all-in SC-only → void −5880).
 */
export function reversePostedLine(original: {
  net: number;
  scAmount?: number;
  gstAmount?: number;
  totalAmount?: number;
  sourceType?: string;
}, propertyId: string) {
  if (
    typeof original.totalAmount === "number" &&
    Number.isFinite(original.totalAmount)
  ) {
    return {
      netAmount: -original.net,
      scAmount: -(original.scAmount ?? 0),
      gstAmount: -(original.gstAmount ?? 0),
      totalAmount: -original.totalAmount,
    };
  }
  const tax = quoteLineNet(propertyId, Math.abs(original.net), original.sourceType);
  const sign = original.net < 0 ? 1 : -1;
  return {
    netAmount: -original.net,
    scAmount: sign * tax.serviceChargeBtn,
    gstAmount: sign * tax.gstBtn,
    totalAmount: sign * tax.totalBtn,
  };
}

const postChargeSchema = z.object({
  propertyId: z.string().uuid(),
  folioId: z.string().uuid(),
  description: z.string().min(1),
  netAmount: z.number(),
  kind: z.string().default("charge"),
  stream: z.enum(["master", "personal"]).optional(),
  /** Stay night the charge belongs to (revenue/occupancy reports). */
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  idempotencyKey: idempotencyKeySchema,
});

const staffUuidSchema = z.string().uuid();
function actorStaffUuid(staffId: string | undefined): string | null {
  return staffUuidSchema.safeParse(staffId).success ? (staffId as string) : null;
}

registerCommand("finance.postCharge", async (raw, ctx) => {
  const input = postChargeSchema.parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const folio = store.folios.find(
    (f) => f.id === input.folioId && f.propertyId === input.propertyId,
  );
  if (!folio) {
    return { ok: false, error: "Folio not found", code: "NOT_FOUND" };
  }
  if (folio.status !== "open") {
    return { ok: false, error: `Folio is ${folio.status}`, code: "STATE" };
  }

  /*
   * Replay only by idempotency key. Matching by description + amount collapsed real repeat
   * charges (two lost keys) and silently skipped re-posts of a night whose earlier line had
   * been reversed, leaving that night at Nu 0.
   */
  const prior = store.folioLines.find((l) => l.idempotencyKey === input.idempotencyKey);
  if (prior && prior.folioId !== folio.id) {
    return {
      ok: false,
      error: "Idempotency key already used on another folio",
      code: "IDEMPOTENCY_KEY_CONFLICT",
    };
  }
  if (prior && findReversalOf(store.folioLines, prior)) {
    return {
      ok: false,
      error: "This charge was reversed — post it again as a new charge",
      code: "IDEMPOTENCY_REVERSED",
    };
  }
  if (prior) {
    const stream =
      prior.stream ?? (folio.payerType === "agent" ? "master" : "personal");
    const taxPrior =
      typeof prior.totalAmount === "number" && Number.isFinite(prior.totalAmount)
        ? null
        : quoteLineNet(input.propertyId, Math.abs(prior.net), prior.sourceType);
    const signPrior = prior.net < 0 ? -1 : 1;
    return {
      ok: true,
      data: {
        id: prior.id,
        folioId: folio.id,
        propertyId: input.propertyId,
        description: prior.description,
        kind: prior.sourceType,
        stream,
        netAmount: prior.net,
        scAmount:
          prior.scAmount ??
          (taxPrior ? signPrior * taxPrior.serviceChargeBtn : 0),
        gstAmount:
          prior.gstAmount ??
          (taxPrior ? signPrior * taxPrior.gstBtn : 0),
        totalAmount:
          prior.totalAmount ??
          (taxPrior ? signPrior * taxPrior.totalBtn : prior.net),
        voided: false,
        postedAt: new Date().toISOString(),
        balance: folio.balance,
        bookingId: folio.bookingId,
        payerType: folio.payerType,
        idempotent: true,
      },
    };
  }

  const tax = quoteLineNet(input.propertyId, Math.abs(input.netAmount), input.kind);
  const sign = input.netAmount < 0 ? -1 : 1;
  const line = {
    id: crypto.randomUUID(),
    folioId: folio.id,
    propertyId: input.propertyId,
    description: input.description,
    kind: input.kind,
    stream: input.stream ?? (folio.payerType === "agent" ? "master" : "personal"),
    netAmount: sign * tax.amountBtn,
    scAmount: sign * tax.serviceChargeBtn,
    gstAmount: sign * tax.gstBtn,
    totalAmount: sign * tax.totalBtn,
    voided: false,
    postedAt: new Date().toISOString(),
  };

  store.folioLines.push({
    id: line.id,
    folioId: folio.id,
    propertyId: input.propertyId,
    description: line.description,
    net: line.netAmount,
    scAmount: line.scAmount,
    gstAmount: line.gstAmount,
    totalAmount: line.totalAmount,
    sourceType: input.kind,
    sourceId: line.id,
    stream: line.stream,
    idempotencyKey: input.idempotencyKey,
  });
  folio.balance = Math.round((folio.balance + line.totalAmount) * 100) / 100;

  const db = getDb();
  if (db) {
    const persisted = await postChargePersist(db, {
      propertyId: input.propertyId,
      folioId: folio.id,
      lineId: line.id,
      kind: input.kind,
      description: line.description,
      netAmount: line.netAmount,
      scAmount: line.scAmount,
      gstAmount: line.gstAmount,
      totalAmount: line.totalAmount,
      idempotencyKey: input.idempotencyKey,
      serviceDate: input.serviceDate ?? null,
      postedByStaffId: actorStaffUuid(ctx.actor.staffId),
    });
    if (!persisted.ok) {
      folio.balance = Math.round((folio.balance - line.totalAmount) * 100) / 100;
      store.folioLines = store.folioLines.filter((l) => l.id !== line.id);
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "finance.postCharge",
    entityType: "folio",
    entityId: input.folioId,
    after: { ...line, balance: folio.balance },
  });
  ctx.emit({
    type: "folio.balance_changed",
    aggregateType: "folio",
    aggregateId: input.folioId,
    payload: { delta: line.totalAmount, balance: folio.balance },
  });
  return {
    ok: true,
    data: {
      ...line,
      balance: folio.balance,
      bookingId: folio.bookingId,
      payerType: folio.payerType,
    },
  };
});

const postPaymentSchema = z.object({
  propertyId: z.string().uuid(),
  folioId: z.string().uuid(),
  amount: z.number().positive(),
  method: z.enum(["cash", "card", "mbob", "bank", "agent_credit", "rma_qr", "city_ledger"]),
  idempotencyKey: idempotencyKeySchema,
});

registerCommand("finance.postPayment", async (raw, ctx) => {
  const input = postPaymentSchema.parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const folio = store.folios.find(
    (f) => f.id === input.folioId && f.propertyId === input.propertyId,
  );
  if (!folio) {
    return { ok: false, error: "Folio not found", code: "NOT_FOUND" };
  }
  if (folio.status !== "open") {
    return { ok: false, error: `Folio is ${folio.status}`, code: "STATE" };
  }

  const paymentId = crypto.randomUUID();
  const amount = Math.round(input.amount * 100) / 100;
  store.folioLines.push({
    id: paymentId,
    folioId: folio.id,
    propertyId: input.propertyId,
    description: `Payment · ${input.method}`,
    net: -amount,
    sourceType: "payment",
    sourceId: paymentId,
  });
  folio.balance = Math.round((folio.balance - amount) * 100) / 100;

  const dbPay = getDb();
  if (dbPay) {
    const persisted = await postPaymentPersist(dbPay, {
      propertyId: input.propertyId,
      folioId: folio.id,
      paymentId,
      method: input.method,
      amount,
      idempotencyKey: input.idempotencyKey,
      postedByStaffId: actorStaffUuid(ctx.actor.staffId),
    });
    if (!persisted.ok) {
      folio.balance = Math.round((folio.balance + amount) * 100) / 100;
      store.folioLines = store.folioLines.filter((l) => l.id !== paymentId);
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "finance.postPayment",
    entityType: "folio",
    entityId: input.folioId,
    after: { paymentId, amount, method: input.method, balance: folio.balance },
  });
  ctx.emit({
    type: "payment.received",
    aggregateType: "folio",
    aggregateId: input.folioId,
    payload: { paymentId, amount, method: input.method },
  });
  ctx.emit({
    type: "folio.balance_changed",
    aggregateType: "folio",
    aggregateId: input.folioId,
    payload: { delta: -amount, balance: folio.balance },
  });
  return {
    ok: true,
    data: {
      paymentId,
      amount,
      method: input.method,
      balance: folio.balance,
      bookingId: folio.bookingId,
      payerType: folio.payerType,
      description: `Payment · ${input.method}`,
      totalAmount: -amount,
      netAmount: -amount,
      scAmount: 0,
      gstAmount: 0,
      kind: "payment",
      postedAt: new Date().toISOString(),
    },
  };
});

const voidLineSchema = z.object({
  propertyId: z.string().uuid(),
  folioId: z.string().uuid(),
  lineId: z.string().uuid(),
  reason: z.string().trim().min(2).max(200),
  idempotencyKey: idempotencyKeySchema,
});

type VoidLineInput = z.infer<typeof voidLineSchema>;

/** Desk void: a manager approves with their own PIN (verified server-side, manager role only). */
registerCommand("finance.voidLineWithReversal", async (raw, ctx) => {
  const input = voidLineSchema
    .extend({
      managerPin: z.string().trim().regex(/^\d{4,8}$/, "Manager PIN must be 4–8 digits").optional(),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  /* Already reversed (e.g. by undo check-in on the server) → pure replay, nothing moves. */
  const original = store.folioLines.find(
    (l) => l.id === input.lineId && l.folioId === input.folioId && l.propertyId === input.propertyId,
  );
  if (original && findReversalOf(store.folioLines, original)) {
    return voidLineWithReversalCore(input, ctx);
  }
  if (!input.managerPin) {
    return { ok: false, error: "Manager PIN required to reverse a bill line", code: "PIN" };
  }
  const pin = await verifyManagerPinForProperty(input.propertyId, input.managerPin);
  if (!pin.ok) return { ok: false, error: pin.error, code: "PIN" };
  return voidLineWithReversalCore(input, ctx, { approvedBy: pin.name });
});

/**
 * Append-only reversal of one posted line. Server flows (undo check-in) call this directly;
 * desk staff go through the PIN-gated command above.
 */
export type VoidLineAck = {
  reversalId: string;
  originalLineId: string;
  balance: number;
  description: string;
  totalAmount: number;
  netAmount: number;
  kind: "adjustment";
  postedAt: string;
  replay?: boolean;
};

export async function voidLineWithReversalCore(
  input: VoidLineInput,
  ctx: CommandContext,
  opts: { approvedBy?: string } = {},
): Promise<CommandResult<VoidLineAck>> {
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const folio = store.folios.find(
    (f) => f.id === input.folioId && f.propertyId === input.propertyId,
  );
  if (!folio) {
    return { ok: false, error: "Folio not found", code: "NOT_FOUND" };
  }
  const original = store.folioLines.find(
    (l) => l.id === input.lineId && l.folioId === input.folioId,
  );
  if (!original) {
    return { ok: false, error: "Line not found", code: "NOT_FOUND" };
  }
  if (original.sourceType === "payment" || original.sourceType === "reversal") {
    return { ok: false, error: "Cannot void this line kind", code: "STATE" };
  }
  const already = findReversalOf(store.folioLines, original);
  if (already) {
    return {
      ok: true,
      data: {
        reversalId: already.id,
        originalLineId: original.id,
        balance: folio.balance,
        description: already.description,
        totalAmount: already.net,
        netAmount: already.net,
        kind: "adjustment",
        postedAt: new Date().toISOString(),
        replay: true,
      },
    };
  }

  const reversalId = crypto.randomUUID();
  const reversed = reversePostedLine(original, input.propertyId);
  const description = `Reversal · ${original.description} · ${input.reason}`;
  store.folioLines.push({
    id: reversalId,
    folioId: folio.id,
    propertyId: input.propertyId,
    description,
    net: reversed.netAmount,
    scAmount: reversed.scAmount,
    gstAmount: reversed.gstAmount,
    totalAmount: reversed.totalAmount,
    sourceType: "reversal",
    sourceId: original.id,
    idempotencyKey: input.idempotencyKey,
  });
  const delta = reversed.totalAmount;
  const prevBalance = folio.balance;
  folio.balance = Math.round((folio.balance + delta) * 100) / 100;

  const dbVoid = getDb();
  if (dbVoid) {
    const persisted = await voidLineWithReversalPersist(dbVoid, {
      propertyId: input.propertyId,
      folioId: folio.id,
      reversalId,
      originalLineId: original.id,
      description,
      netAmount: reversed.netAmount,
      scAmount: reversed.scAmount,
      gstAmount: reversed.gstAmount,
      totalAmount: delta,
      idempotencyKey: input.idempotencyKey,
      postedByStaffId: actorStaffUuid(ctx.actor.staffId),
    });
    if (!persisted.ok) {
      store.folioLines = store.folioLines.filter((l) => l.id !== reversalId);
      folio.balance = prevBalance;
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "finance.voidLineWithReversal",
    entityType: "folio_line",
    entityId: original.id,
    reason: input.reason,
    after: { reversalId, balance: folio.balance, approvedBy: opts.approvedBy ?? null },
  });
  ctx.emit({
    type: "folio.balance_changed",
    aggregateType: "folio",
    aggregateId: folio.id,
    payload: { delta, balance: folio.balance, reversalOf: original.id },
  });
  return {
    ok: true,
    data: {
      reversalId,
      originalLineId: original.id,
      balance: folio.balance,
      description: `Reversal · ${original.description}`,
      totalAmount: delta,
      netAmount: reversed.netAmount,
      kind: "adjustment",
      postedAt: new Date().toISOString(),
    },
  };
}

const issueFiscalSchema = z.object({
  propertyId: z.string().uuid(),
  folioId: z.string().uuid().nullable().optional(),
  kind: z.enum(["PSBN", "INV"]),
  amount: z.number().positive(),
  party: z.string().min(1).max(200),
  partyType: z.enum(["guest", "agent"]),
  guestName: z.string().max(200).optional(),
  stayRef: z.string().max(80).optional(),
  bookingId: z.string().uuid().optional(),
  /** Credit invoices stay unpaid in sales until settleFiscalDoc. */
  settlementStatus: z.enum(["unpaid", "partial", "paid"]).optional(),
  year: z.number().int().optional(),
  idempotencyKey: idempotencyKeySchema,
});

function memoryDocToSealed(
  d: (typeof store.fiscalDocs)[number],
): SealedFiscalDoc {
  return {
    id: d.id,
    propertyId: d.propertyId,
    folioId: d.folioId,
    kind: d.kind,
    docNo: d.docNo,
    status: d.status,
    settlementStatus: d.settlementStatus,
    amount: d.amount,
    party: d.party,
    partyType: d.partyType,
    guestName: d.guestName,
    stayRef: d.stayRef,
    bookingId: d.bookingId,
    at: d.at,
    paidAt: d.paidAt,
    voidReason: d.voidReason,
    supersededById: d.supersededById,
    rcpDocNo: d.rcpDocNo,
    externalRef: d.externalRef,
    tender: d.tender,
  };
}

registerCommand("finance.issueFiscalDoc", async (raw, ctx) => {
  const input = issueFiscalSchema.parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const replay = store.fiscalDocs.find(
    (d) =>
      d.propertyId === input.propertyId &&
      d.idempotencyKey === input.idempotencyKey,
  );
  if (replay) {
    return {
      ok: true,
      data: {
        id: replay.id,
        docNo: replay.docNo,
        kind: replay.kind,
        amount: replay.amount,
        status: replay.status,
        settlementStatus: replay.settlementStatus,
        replay: true,
      },
    };
  }

  if (input.folioId) {
    const folio = store.folios.find(
      (f) => f.id === input.folioId && f.propertyId === input.propertyId,
    );
    if (!folio) {
      return { ok: false, error: "Folio not found", code: "NOT_FOUND" };
    }
  }

  const year = input.year ?? new Date().getFullYear();
  const id = crypto.randomUUID();
  const settlementStatus = input.settlementStatus ?? "unpaid";
  let docNo: string;
  const db = getDb();
  if (db) {
    const persisted = await issueFiscalDocPersist(db, {
      id,
      propertyId: input.propertyId,
      folioId: input.folioId ?? null,
      kind: input.kind,
      amount: input.amount,
      party: input.party,
      partyType: input.partyType,
      guestName: input.guestName,
      stayRef: input.stayRef,
      bookingId: input.bookingId,
      settlementStatus,
      idempotencyKey: input.idempotencyKey,
      year,
    });
    if (!persisted.ok) {
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
    docNo = persisted.docNo;
  } else {
    const seq = store.nextFiscalSeq(
      input.propertyId,
      sequenceKindForFiscal(input.kind),
      year,
    );
    docNo = formatFiscalDocNo(input.kind, seq, year);
  }

  store.fiscalDocs.unshift({
    id,
    propertyId: input.propertyId,
    folioId: input.folioId ?? null,
    kind: input.kind,
    docNo,
    status: "issued",
    settlementStatus,
    amount: Math.round(input.amount * 100) / 100,
    party: input.party,
    partyType: input.partyType,
    guestName: input.guestName,
    stayRef: input.stayRef,
    bookingId: input.bookingId,
    at: new Date().toISOString(),
    idempotencyKey: input.idempotencyKey,
  });

  ctx.audit({
    action: "finance.issueFiscalDoc",
    entityType: "fiscal_doc",
    entityId: id,
    after: { docNo, kind: input.kind, settlementStatus, amount: input.amount },
  });
  ctx.emit({
    type: "fiscal_doc.issued",
    aggregateType: "fiscal_doc",
    aggregateId: id,
    payload: {
      docNo,
      kind: input.kind,
      folioId: input.folioId ?? null,
      settlementStatus,
      amount: input.amount,
    },
  });
  return {
    ok: true,
    data: {
      id,
      docNo,
      kind: input.kind,
      amount: Math.round(input.amount * 100) / 100,
      status: "issued" as const,
      settlementStatus,
    },
  };
});

registerCommand("finance.voidFiscalDoc", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      docId: z.string().uuid(),
      reason: z.string().min(2).max(200),
      managerPin: z.string().min(4).max(8).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const idx = store.fiscalDocs.findIndex(
    (d) => d.id === input.docId && d.propertyId === input.propertyId,
  );
  if (idx < 0) {
    return { ok: false, error: "Fiscal doc not found", code: "NOT_FOUND" };
  }
  const current = store.fiscalDocs[idx]!;
  const voided = voidSealedFiscalDoc(memoryDocToSealed(current), input.reason);
  if (!voided.ok) {
    return { ok: false, error: voided.error, code: "STATE" };
  }

  store.fiscalDocs[idx] = {
    ...current,
    status: "void",
    voidReason: input.reason.trim(),
  };

  const db = getDb();
  if (db) {
    const persisted = await voidFiscalDocPersist(db, {
      propertyId: input.propertyId,
      docId: input.docId,
      reason: input.reason.trim(),
    });
    if (!persisted.ok) {
      store.fiscalDocs[idx] = current;
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "finance.voidFiscalDoc",
    entityType: "fiscal_doc",
    entityId: input.docId,
    reason: input.reason,
    after: { docNo: current.docNo, status: "void" },
  });
  ctx.emit({
    type: "fiscal_doc.voided",
    aggregateType: "fiscal_doc",
    aggregateId: input.docId,
    payload: { docNo: current.docNo, reason: input.reason },
  });
  return {
    ok: true,
    data: {
      id: input.docId,
      docNo: current.docNo,
      status: "void" as const,
      amount: current.amount,
    },
  };
});

registerCommand("finance.reissueFiscalDoc", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      docId: z.string().uuid(),
      reason: z.string().min(2).max(200),
      managerPin: z.string().min(4).max(8).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const idx = store.fiscalDocs.findIndex(
    (d) => d.id === input.docId && d.propertyId === input.propertyId,
  );
  if (idx < 0) {
    return { ok: false, error: "Fiscal doc not found", code: "NOT_FOUND" };
  }
  let current = store.fiscalDocs[idx]!;
  if (current.status === "issued") {
    const voided = voidSealedFiscalDoc(memoryDocToSealed(current), input.reason);
    if (!voided.ok) {
      return { ok: false, error: voided.error, code: "STATE" };
    }
    current = {
      ...current,
      status: "void",
      voidReason: input.reason.trim(),
    };
    store.fiscalDocs[idx] = current;
  }

  const year = new Date().getFullYear();
  const newId = crypto.randomUUID();
  let newDocNo: string;
  const db = getDb();
  if (db && (current.kind === "INV" || current.kind === "PSBN")) {
    const persisted = await issueFiscalDocPersist(db, {
      id: newId,
      propertyId: input.propertyId,
      folioId: current.folioId,
      kind: current.kind,
      amount: current.amount,
      party: current.party,
      partyType: current.partyType,
      guestName: current.guestName,
      stayRef: current.stayRef,
      bookingId: current.bookingId,
      settlementStatus: "unpaid",
      idempotencyKey: input.idempotencyKey,
      year,
    });
    if (!persisted.ok) {
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
    newDocNo = persisted.docNo;
    await voidFiscalDocPersist(db, {
      propertyId: input.propertyId,
      docId: input.docId,
      reason: input.reason.trim(),
    });
  } else if (current.kind === "INV" || current.kind === "PSBN") {
    const seq = store.nextFiscalSeq(
      input.propertyId,
      sequenceKindForFiscal(current.kind),
      year,
    );
    newDocNo = formatFiscalDocNo(current.kind, seq, year);
  } else {
    return { ok: false, error: "REISSUE_TAX_INVOICE_ONLY", code: "STATE" };
  }

  const pair = reissueAfterVoid(memoryDocToSealed(current), {
    id: newId,
    docNo: newDocNo,
  });
  if (!pair.ok) {
    return { ok: false, error: pair.error, code: "STATE" };
  }

  store.fiscalDocs[idx] = {
    ...current,
    status: "superseded",
    supersededById: newId,
  };
  store.fiscalDocs.unshift({
    id: newId,
    propertyId: input.propertyId,
    folioId: current.folioId,
    kind: current.kind,
    docNo: newDocNo,
    status: "issued",
    settlementStatus: "unpaid",
    amount: current.amount,
    party: current.party,
    partyType: current.partyType,
    guestName: current.guestName,
    stayRef: current.stayRef,
    bookingId: current.bookingId,
    at: new Date().toISOString(),
    idempotencyKey: input.idempotencyKey,
  });

  ctx.audit({
    action: "finance.reissueFiscalDoc",
    entityType: "fiscal_doc",
    entityId: newId,
    reason: input.reason,
    after: { priorDocNo: current.docNo, docNo: newDocNo },
  });
  ctx.emit({
    type: "fiscal_doc.issued",
    aggregateType: "fiscal_doc",
    aggregateId: newId,
    payload: {
      docNo: newDocNo,
      kind: current.kind,
      reissueOf: current.docNo,
    },
  });
  return {
    ok: true,
    data: {
      priorId: input.docId,
      priorDocNo: current.docNo,
      id: newId,
      docNo: newDocNo,
      kind: current.kind,
      amount: current.amount,
      status: "issued" as const,
      settlementStatus: "unpaid" as const,
    },
  };
});

registerCommand("finance.settleFiscalDoc", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      docId: z.string().uuid(),
      amount: z.number().positive(),
      tender: z.enum(["cash", "card", "mbob", "bank", "agent_credit", "rma_qr"]),
      externalRef: z.string().max(120).optional(),
      folioId: z.string().uuid().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const idx = store.fiscalDocs.findIndex(
    (d) => d.id === input.docId && d.propertyId === input.propertyId,
  );
  if (idx < 0) {
    return { ok: false, error: "Fiscal doc not found", code: "NOT_FOUND" };
  }
  const current = store.fiscalDocs[idx]!;
  const year = new Date().getFullYear();
  const rcpSeq = store.nextFiscalSeq(
    input.propertyId,
    sequenceKindForFiscal("RCP"),
    year,
  );
  const rcpDocNo = formatFiscalDocNo("RCP", rcpSeq, year);
  const settled = applySettlementPayment(memoryDocToSealed(current), {
    payAmount: input.amount,
    tender: input.tender,
    externalRef: input.externalRef,
    rcpDocNo,
  });
  if (!settled.ok) {
    return { ok: false, error: settled.error, code: "STATE" };
  }

  const paymentId = crypto.randomUUID();
  const rcpId = crypto.randomUUID();
  const folioId = input.folioId ?? current.folioId;
  const prior = { ...current };

  store.fiscalDocs[idx] = {
    ...current,
    settlementStatus: settled.doc.settlementStatus,
    paidAt: settled.doc.paidAt,
    rcpDocNo,
    externalRef: input.externalRef,
    tender: input.tender,
    amount: current.amount,
  };
  store.fiscalDocs.unshift({
    id: rcpId,
    propertyId: input.propertyId,
    folioId,
    kind: "RCP",
    docNo: rcpDocNo,
    status: "issued",
    settlementStatus: "paid",
    amount: Math.round(input.amount * 100) / 100,
    party: current.party,
    partyType: current.partyType,
    at: new Date().toISOString(),
    tender: input.tender,
    externalRef: input.externalRef,
    idempotencyKey: input.idempotencyKey,
  });

  const db = getDb();
  if (db && folioId) {
    const persisted = await settleFiscalDocPersist(db, {
      propertyId: input.propertyId,
      docId: input.docId,
      paymentId,
      folioId,
      amount: input.amount,
      tender: input.tender,
      externalRef: input.externalRef,
      rcpDocNo,
      rcpId,
      settlementStatus:
        settled.doc.settlementStatus === "paid" ? "paid" : "partial",
      idempotencyKey: input.idempotencyKey,
      paidAt: settled.doc.paidAt,
    });
    if (!persisted.ok) {
      store.fiscalDocs[idx] = prior;
      store.fiscalDocs = store.fiscalDocs.filter((d) => d.id !== rcpId);
      return { ok: false, error: persisted.error, code: "PERSIST" };
    }
  }

  ctx.audit({
    action: "finance.settleFiscalDoc",
    entityType: "fiscal_doc",
    entityId: input.docId,
    after: {
      settlementStatus: settled.doc.settlementStatus,
      rcpDocNo,
      tender: input.tender,
      externalRef: input.externalRef,
      amount: current.amount,
    },
  });
  ctx.emit({
    type: "payment.received",
    aggregateType: "fiscal_doc",
    aggregateId: input.docId,
    payload: {
      paymentId,
      rcpDocNo,
      amount: input.amount,
      tender: input.tender,
      externalRef: input.externalRef,
    },
  });
  return {
    ok: true,
    data: {
      id: input.docId,
      docNo: current.docNo,
      amount: current.amount,
      settlementStatus: settled.doc.settlementStatus,
      rcpDocNo,
      rcpId,
      paymentId,
      tender: input.tender,
      externalRef: input.externalRef ?? null,
    },
  };
});

registerCommand("finance.listFiscalDocs", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      from: z.string().optional(),
      to: z.string().optional(),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const db = getDb();
  const docs = db
    ? await listFiscalDocsPersist(db, input.propertyId)
    : store.fiscalDocs
        .filter((d) => d.propertyId === input.propertyId)
        .map(memoryDocToSealed);
  const sales = buildGstSalesRows(docs, { from: input.from, to: input.to });
  return {
    ok: true,
    data: {
      docs: docs.filter((d) => d.kind !== "RCP" || true),
      sales,
    },
  };
});

registerCommand("finance.assertNightAuditFiscalBoundary", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      issuedFiscalDocs: z.number().int().nonnegative().optional(),
      markedFiscalPaid: z.number().int().nonnegative().optional(),
      mutatedFiscalAmounts: z.number().int().nonnegative().optional(),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const check = assertNightAuditFiscalBoundary({
    issuedFiscalDocs: input.issuedFiscalDocs,
    markedFiscalPaid: input.markedFiscalPaid,
    mutatedFiscalAmounts: input.mutatedFiscalAmounts,
  });
  if (!check.ok) {
    return { ok: false, error: check.error, code: "BOUNDARY" };
  }
  return { ok: true, data: { ok: true } };
});

registerCommand("compliance.generateReturn", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      periodFrom: z.string(),
      periodTo: z.string(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("compliance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) {
    return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  }
  const periodYm = input.periodFrom.slice(0, 7);
  const folio = await queryParams<{ taxable: string | number; gst: string | number }>(
    `SELECT COALESCE(SUM(net_amount), 0) AS taxable, COALESCE(SUM(gst_amount), 0) AS gst
     FROM v2.folio_lines
     WHERE property_id = $1::uuid
       AND (created_at AT TIME ZONE 'Asia/Thimphu')::date BETWEEN $2::date AND $3::date`,
    [input.propertyId, input.periodFrom, input.periodTo],
  );
  const pos = await queryParams<{ taxable: string | number; gst: string | number }>(
    `SELECT COALESCE(SUM(net_amount), 0) AS taxable, COALESCE(SUM(gst_amount), 0) AS gst
     FROM v2.pos_orders
     WHERE property_id = $1::uuid AND status = 'settled'
       AND coalesce(business_date, (created_at AT TIME ZONE 'Asia/Thimphu')::date)
           BETWEEN $2::date AND $3::date`,
    [input.propertyId, input.periodFrom, input.periodTo],
  );
  const purchases = await queryParams<{ taxable: string | number; gst: string | number }>(
    `SELECT COALESCE(SUM(taxable_btn), 0) AS taxable, COALESCE(SUM(gst_btn), 0) AS gst
     FROM v2.procurement_bills
     WHERE property_id = $1::uuid
       AND bill_date BETWEEN $2::date AND $3::date
       AND status <> 'voided'`,
    [input.propertyId, input.periodFrom, input.periodTo],
  );
  const outputSales = Number(folio[0]?.taxable ?? 0) + Number(pos[0]?.taxable ?? 0);
  const outputGst = Number(folio[0]?.gst ?? 0) + Number(pos[0]?.gst ?? 0);
  const inputPurchase = Number(purchases[0]?.taxable ?? 0);
  const inputGst = Number(purchases[0]?.gst ?? 0);
  const netPayable = Math.round((outputGst - inputGst) * 100) / 100;
  const rows = await queryParams<{ id: string }>(
    `INSERT INTO v2.gst_filings (
       property_id, period_ym, from_day, to_day, status,
       output_sales_nu, output_gst_nu, input_purchase_nu, input_gst_nu, net_payable_nu, updated_at
     ) VALUES (
       $1::uuid, $2, $3::date, $4::date, 'open',
       $5, $6, $7, $8, $9, now()
     )
     ON CONFLICT (property_id, period_ym) DO UPDATE SET
       from_day = EXCLUDED.from_day,
       to_day = EXCLUDED.to_day,
       output_sales_nu = EXCLUDED.output_sales_nu,
       output_gst_nu = EXCLUDED.output_gst_nu,
       input_purchase_nu = EXCLUDED.input_purchase_nu,
       input_gst_nu = EXCLUDED.input_gst_nu,
       net_payable_nu = EXCLUDED.net_payable_nu,
       version = v2.gst_filings.version + 1,
       updated_at = now()
     RETURNING id`,
    [
      input.propertyId,
      periodYm,
      input.periodFrom,
      input.periodTo,
      outputSales,
      outputGst,
      inputPurchase,
      inputGst,
      netPayable,
    ],
  );
  return {
    ok: true,
    data: {
      filingId: rows[0]?.id,
      periodFrom: input.periodFrom,
      periodTo: input.periodTo,
      status: "open",
      outputSalesNu: outputSales,
      outputGstNu: outputGst,
      inputPurchaseNu: inputPurchase,
      inputGstNu: inputGst,
      netPayableNu: netPayable,
    },
  };
});

/* reports.run lives in wave-reports.ts (Postgres-backed). */
