/**
 * Gapless fiscal document persistence — property_sequences + fiscal_docs.
 * SOURCE-MAP: MERGE from droplet next_property_sequence / fiscal_documents patterns.
 */
import { and, eq, sql } from "drizzle-orm";
import {
  formatFiscalDocNo,
  sequenceKindForFiscal,
  type SealedFiscalDoc,
} from "@hos-v2/domain";
import type { Db } from "./client.js";
import { fiscalDocs, payments, propertySequences, properties } from "./schema.js";

function money(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

async function ensureProperty(db: Db, propertyId: string): Promise<void> {
  const existing = await db
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  if (existing[0]?.id) return;
  throw new Error("PROPERTY_NOT_FOUND");
}

/** Gapless next value for kind+year (transactional upsert). */
export async function nextPropertySequence(
  db: Db,
  input: { propertyId: string; kind: string; year: number },
): Promise<number> {
  return db.transaction(async (tx) => {
    await tx
      .insert(propertySequences)
      .values({
        propertyId: input.propertyId,
        kind: input.kind,
        year: input.year,
        lastValue: 0,
      })
      .onConflictDoNothing();

    const updated = await tx
      .update(propertySequences)
      .set({ lastValue: sql`${propertySequences.lastValue} + 1` })
      .where(
        and(
          eq(propertySequences.propertyId, input.propertyId),
          eq(propertySequences.kind, input.kind),
          eq(propertySequences.year, input.year),
        ),
      )
      .returning({ lastValue: propertySequences.lastValue });

    const n = updated[0]?.lastValue;
    if (n == null || n < 1) throw new Error("SEQUENCE_ALLOC_FAILED");
    return n;
  });
}

export async function issueFiscalDocPersist(
  db: Db,
  input: {
    id: string;
    propertyId: string;
    folioId: string | null;
    kind: "PSBN" | "INV" | "RCP";
    amount: number;
    party: string;
    partyType: "guest" | "agent";
    guestName?: string;
    stayRef?: string;
    bookingId?: string;
    settlementStatus?: "unpaid" | "partial" | "paid";
    idempotencyKey: string;
    year?: number;
  },
): Promise<
  | { ok: true; docNo: string; seq: number; replay?: boolean }
  | { ok: false; error: string }
> {
  try {
    await ensureProperty(db, input.propertyId);
    const year = input.year ?? new Date().getFullYear();
    const seqKind = sequenceKindForFiscal(input.kind);

    const existing = await db
      .select()
      .from(fiscalDocs)
      .where(
        and(
          eq(fiscalDocs.propertyId, input.propertyId),
          eq(fiscalDocs.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    if (existing[0]) {
      return {
        ok: true,
        docNo: existing[0].docNo,
        seq: 0,
        replay: true,
      };
    }

    const seq = await nextPropertySequence(db, {
      propertyId: input.propertyId,
      kind: seqKind,
      year,
    });
    const docNo = formatFiscalDocNo(input.kind, seq, year);

    await db.insert(fiscalDocs).values({
      id: input.id,
      propertyId: input.propertyId,
      folioId: input.folioId,
      kind: input.kind,
      docNo,
      status: "issued",
      amount: money(input.amount),
      settlementStatus: input.settlementStatus ?? "unpaid",
      party: input.party,
      partyType: input.partyType,
      guestName: input.guestName ?? null,
      stayRef: input.stayRef ?? null,
      bookingId: input.bookingId ?? null,
      idempotencyKey: input.idempotencyKey,
    });

    return { ok: true, docNo, seq };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|duplicate/i.test(msg) && input.idempotencyKey) {
      const again = await db
        .select()
        .from(fiscalDocs)
        .where(
          and(
            eq(fiscalDocs.propertyId, input.propertyId),
            eq(fiscalDocs.idempotencyKey, input.idempotencyKey),
          ),
        )
        .limit(1);
      if (again[0]) {
        return { ok: true, docNo: again[0].docNo, seq: 0, replay: true };
      }
    }
    console.error("[fiscal-persist] issueFiscalDocPersist failed", { err: msg });
    return { ok: false, error: "FISCAL_ISSUE_PERSIST_FAILED" };
  }
}

export async function voidFiscalDocPersist(
  db: Db,
  input: { propertyId: string; docId: string; reason: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db
      .update(fiscalDocs)
      .set({ status: "void", voidReason: input.reason })
      .where(
        and(eq(fiscalDocs.id, input.docId), eq(fiscalDocs.propertyId, input.propertyId)),
      );
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fiscal-persist] voidFiscalDocPersist failed", { err: msg });
    return { ok: false, error: "FISCAL_VOID_PERSIST_FAILED" };
  }
}

export async function settleFiscalDocPersist(
  db: Db,
  input: {
    propertyId: string;
    docId: string;
    paymentId: string;
    folioId: string;
    amount: number;
    tender: string;
    externalRef?: string;
    rcpDocNo: string;
    rcpId: string;
    settlementStatus: "partial" | "paid";
    idempotencyKey: string;
    paidAt?: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(fiscalDocs)
        .set({
          settlementStatus: input.settlementStatus,
          paidAt:
            input.settlementStatus === "paid"
              ? new Date(input.paidAt ?? Date.now())
              : null,
          rcpDocNo: input.rcpDocNo,
          externalRef: input.externalRef ?? null,
          tender: input.tender,
        })
        .where(
          and(eq(fiscalDocs.id, input.docId), eq(fiscalDocs.propertyId, input.propertyId)),
        );

      await tx.insert(fiscalDocs).values({
        id: input.rcpId,
        propertyId: input.propertyId,
        folioId: input.folioId,
        kind: "RCP",
        docNo: input.rcpDocNo,
        status: "issued",
        amount: money(input.amount),
        settlementStatus: "paid",
        party: null,
        partyType: null,
        idempotencyKey: input.idempotencyKey,
        tender: input.tender,
        externalRef: input.externalRef ?? null,
      });

      await tx.insert(payments).values({
        id: input.paymentId,
        propertyId: input.propertyId,
        folioId: input.folioId,
        method: input.tender,
        amount: money(input.amount),
        fiscalDocId: input.docId,
        externalRef: input.externalRef ?? null,
        receiptDocNo: input.rcpDocNo,
        idempotencyKey: input.idempotencyKey,
      });
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|duplicate/i.test(msg)) return { ok: true };
    console.error("[fiscal-persist] settleFiscalDocPersist failed", { err: msg });
    return { ok: false, error: "FISCAL_SETTLE_PERSIST_FAILED" };
  }
}

export async function listFiscalDocsPersist(
  db: Db,
  propertyId: string,
): Promise<SealedFiscalDoc[]> {
  const rows = await db
    .select()
    .from(fiscalDocs)
    .where(eq(fiscalDocs.propertyId, propertyId));
  return rows.map(rowToSealed);
}

export function rowToSealed(row: typeof fiscalDocs.$inferSelect): SealedFiscalDoc {
  return {
    id: row.id,
    propertyId: row.propertyId,
    folioId: row.folioId,
    kind: row.kind as SealedFiscalDoc["kind"],
    docNo: row.docNo,
    status: row.status as SealedFiscalDoc["status"],
    settlementStatus: (row.settlementStatus ?? "unpaid") as SealedFiscalDoc["settlementStatus"],
    amount: Number(row.amount ?? 0),
    party: row.party ?? "",
    partyType: (row.partyType as "guest" | "agent") ?? "guest",
    guestName: row.guestName ?? undefined,
    stayRef: row.stayRef ?? undefined,
    bookingId: row.bookingId ?? undefined,
    at: row.createdAt?.toISOString?.() ?? new Date().toISOString(),
    paidAt: row.paidAt?.toISOString?.() ?? undefined,
    voidReason: row.voidReason ?? undefined,
    supersededById: row.supersededBy ?? undefined,
    rcpDocNo: row.rcpDocNo ?? undefined,
    externalRef: row.externalRef ?? undefined,
    tender: row.tender ?? undefined,
  };
}
