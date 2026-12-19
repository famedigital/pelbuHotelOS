/**
 * Hermes / Telegram dual-write — pair tokens, chats, events, drafts survive API restart.
 * Memory store remains the hot path; Postgres is boot source of truth.
 */
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "./client.js";
import {
  organizations,
  properties,
  telegramChats,
  telegramDocDrafts,
  telegramEvents,
  telegramPairTokens,
  telegramStaffLinks,
  telegramTopics,
} from "./schema.js";

async function ensureProperty(db: Db, propertyId: string): Promise<void> {
  const existing = await db
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  if (existing[0]?.id) return;
  const orgId = "00000000-0000-4000-8000-0000000000a1";
  await db
    .insert(organizations)
    .values({ id: orgId, name: "Demo Org" })
    .onConflictDoNothing();
  const today = new Date().toISOString().slice(0, 10);
  await db
    .insert(properties)
    .values({
      id: propertyId,
      organizationId: orgId,
      name: "Demo Hotel",
      slug: `demo-${propertyId.slice(0, 8)}`,
      currentBusinessDate: today,
    })
    .onConflictDoNothing();
}

export type HermesHydrateSnapshot = {
  pairTokens: {
    id: string;
    propertyId: string;
    token: string;
    role: string;
    agentId: string | null;
    expiresAt: string;
    usedAt: string | null;
    usedChatId: number | null;
    createdAt: string;
  }[];
  chats: {
    id: string;
    propertyId: string;
    chatId: number;
    chatType: string;
    role: string;
    status: string;
    displayName: string | null;
    tgUsername: string | null;
    agentId: string | null;
    activeMouPropertyId: string | null;
    pairedAt: string;
    revokedAt: string | null;
    lastSeenAt: string | null;
  }[];
  events: {
    id: string;
    propertyId: string;
    chatId: number | null;
    direction: string;
    intent: string;
    payload: Record<string, unknown>;
    createdAt: string;
  }[];
  docDrafts: {
    id: string;
    propertyId: string;
    kind: string;
    status: string;
    ocr: Record<string, unknown>;
    imageRef: string | null;
    suggestedStayId: string | null;
    appliedStayId: string | null;
    createdByChatId: number | null;
    createdAt: string;
    appliedAt: string | null;
  }[];
  staffLinks: {
    id: string;
    propertyId: string;
    tgUserId: number;
    staffName: string;
    role: string;
    linkedAt: string;
    active: boolean;
  }[];
  topics: {
    id: string;
    propertyId: string;
    chatId: number;
    threadId: number;
    kind: string;
  }[];
};

function iso(d: Date | string | null | undefined): string | null {
  if (d == null) return null;
  if (typeof d === "string") return d;
  return d.toISOString();
}

export async function loadHermesSnapshot(
  db: Db,
): Promise<{ ok: true; data: HermesHydrateSnapshot } | { ok: false; error: string }> {
  try {
    const [tokenRows, chatRows, eventRows, draftRows, linkRows, topicRows] =
      await Promise.all([
        db.select().from(telegramPairTokens),
        db.select().from(telegramChats),
        db.select().from(telegramEvents).orderBy(desc(telegramEvents.createdAt)).limit(500),
        db.select().from(telegramDocDrafts),
        db.select().from(telegramStaffLinks),
        db.select().from(telegramTopics),
      ]);

    return {
      ok: true,
      data: {
        pairTokens: tokenRows.map((r) => ({
          id: r.id,
          propertyId: r.propertyId,
          token: r.token,
          role: r.role,
          agentId: r.agentId ?? null,
          expiresAt: iso(r.expiresAt) ?? new Date().toISOString(),
          usedAt: iso(r.usedAt),
          usedChatId: r.usedChatId ?? null,
          createdAt: iso(r.createdAt) ?? new Date().toISOString(),
        })),
        chats: chatRows.map((r) => ({
          id: r.id,
          propertyId: r.propertyId,
          chatId: r.chatId,
          chatType: r.chatType,
          role: r.role,
          status: r.status,
          displayName: r.displayName,
          tgUsername: r.tgUsername,
          agentId: r.agentId ?? null,
          activeMouPropertyId: r.activeMouPropertyId ?? null,
          pairedAt: iso(r.pairedAt) ?? new Date().toISOString(),
          revokedAt: iso(r.revokedAt),
          lastSeenAt: iso(r.lastSeenAt),
        })),
        events: eventRows.map((r) => ({
          id: r.id,
          propertyId: r.propertyId,
          chatId: r.chatId ?? null,
          direction: r.direction,
          intent: r.intent,
          payload: (r.payload ?? {}) as Record<string, unknown>,
          createdAt: iso(r.createdAt) ?? new Date().toISOString(),
        })),
        docDrafts: draftRows.map((r) => ({
          id: r.id,
          propertyId: r.propertyId,
          kind: r.kind,
          status: r.status,
          ocr: (r.ocr ?? {}) as Record<string, unknown>,
          imageRef: r.imageRef,
          suggestedStayId: r.suggestedStayId,
          appliedStayId: r.appliedStayId,
          createdByChatId: r.createdByChatId ?? null,
          createdAt: iso(r.createdAt) ?? new Date().toISOString(),
          appliedAt: iso(r.appliedAt),
        })),
        staffLinks: linkRows.map((r) => ({
          id: r.id,
          propertyId: r.propertyId,
          tgUserId: r.tgUserId,
          staffName: r.staffName,
          role: r.role,
          linkedAt: iso(r.linkedAt) ?? new Date().toISOString(),
          active: r.active,
        })),
        topics: topicRows.map((r) => ({
          id: r.id,
          propertyId: r.propertyId,
          chatId: r.chatId,
          threadId: r.threadId,
          kind: r.kind,
        })),
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[hermes-persist] loadHermesSnapshot failed", { err: msg });
    return { ok: false, error: "HERMES_HYDRATE_FAILED" };
  }
}

export async function upsertPairTokenPersist(
  db: Db,
  input: {
    id: string;
    propertyId: string;
    token: string;
    role: string;
    agentId: string | null;
    expiresAt: string;
    usedAt: string | null;
    usedChatId: number | null;
    createdAt: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    await db
      .insert(telegramPairTokens)
      .values({
        id: input.id,
        propertyId: input.propertyId,
        token: input.token,
        role: input.role,
        agentId: input.agentId,
        expiresAt: new Date(input.expiresAt),
        usedAt: input.usedAt ? new Date(input.usedAt) : null,
        usedChatId: input.usedChatId,
        createdAt: new Date(input.createdAt),
      })
      .onConflictDoUpdate({
        target: telegramPairTokens.id,
        set: {
          usedAt: input.usedAt ? new Date(input.usedAt) : null,
          usedChatId: input.usedChatId,
          role: input.role,
          agentId: input.agentId,
        },
      });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[hermes-persist] upsertPairTokenPersist failed", { err: msg });
    return { ok: false, error: "HERMES_PAIR_TOKEN_PERSIST_FAILED" };
  }
}

export async function upsertTelegramChatPersist(
  db: Db,
  input: {
    id: string;
    propertyId: string;
    chatId: number;
    chatType: string;
    role: string;
    status: string;
    displayName: string | null;
    tgUsername: string | null;
    agentId: string | null;
    activeMouPropertyId: string | null;
    pairedAt: string;
    revokedAt: string | null;
    lastSeenAt: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    await db
      .insert(telegramChats)
      .values({
        id: input.id,
        propertyId: input.propertyId,
        chatId: input.chatId,
        chatType: input.chatType,
        role: input.role,
        status: input.status,
        displayName: input.displayName,
        tgUsername: input.tgUsername,
        agentId: input.agentId,
        activeMouPropertyId: input.activeMouPropertyId,
        pairedAt: new Date(input.pairedAt),
        revokedAt: input.revokedAt ? new Date(input.revokedAt) : null,
        lastSeenAt: input.lastSeenAt ? new Date(input.lastSeenAt) : null,
      })
      .onConflictDoUpdate({
        target: [telegramChats.propertyId, telegramChats.chatId],
        set: {
          id: input.id,
          chatType: input.chatType,
          role: input.role,
          status: input.status,
          displayName: input.displayName,
          tgUsername: input.tgUsername,
          agentId: input.agentId,
          activeMouPropertyId: input.activeMouPropertyId,
          pairedAt: new Date(input.pairedAt),
          revokedAt: input.revokedAt ? new Date(input.revokedAt) : null,
          lastSeenAt: input.lastSeenAt ? new Date(input.lastSeenAt) : null,
        },
      });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|duplicate/i.test(msg)) {
      try {
        await db
          .update(telegramChats)
          .set({
            role: input.role,
            status: input.status,
            displayName: input.displayName,
            tgUsername: input.tgUsername,
            agentId: input.agentId,
            activeMouPropertyId: input.activeMouPropertyId,
            pairedAt: new Date(input.pairedAt),
            revokedAt: input.revokedAt ? new Date(input.revokedAt) : null,
            lastSeenAt: input.lastSeenAt ? new Date(input.lastSeenAt) : null,
          })
          .where(
            and(
              eq(telegramChats.propertyId, input.propertyId),
              eq(telegramChats.chatId, input.chatId),
            ),
          );
        return { ok: true };
      } catch (err2) {
        const msg2 = err2 instanceof Error ? err2.message : String(err2);
        console.error("[hermes-persist] upsertTelegramChatPersist retry failed", {
          err: msg2,
        });
        return { ok: false, error: "HERMES_CHAT_PERSIST_FAILED" };
      }
    }
    console.error("[hermes-persist] upsertTelegramChatPersist failed", { err: msg });
    return { ok: false, error: "HERMES_CHAT_PERSIST_FAILED" };
  }
}

export async function insertTelegramEventPersist(
  db: Db,
  input: {
    id: string;
    propertyId: string;
    chatId: number | null;
    direction: string;
    intent: string;
    payload: Record<string, unknown>;
    createdAt: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    await db
      .insert(telegramEvents)
      .values({
        id: input.id,
        propertyId: input.propertyId,
        chatId: input.chatId,
        direction: input.direction,
        intent: input.intent,
        payload: input.payload,
        createdAt: new Date(input.createdAt),
      })
      .onConflictDoNothing();
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[hermes-persist] insertTelegramEventPersist failed", { err: msg });
    return { ok: false, error: "HERMES_EVENT_PERSIST_FAILED" };
  }
}

export async function upsertTelegramDocDraftPersist(
  db: Db,
  input: {
    id: string;
    propertyId: string;
    kind: string;
    status: string;
    ocr: Record<string, unknown>;
    imageRef: string | null;
    suggestedStayId: string | null;
    appliedStayId: string | null;
    createdByChatId: number | null;
    createdAt: string;
    appliedAt: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    await db
      .insert(telegramDocDrafts)
      .values({
        id: input.id,
        propertyId: input.propertyId,
        kind: input.kind,
        status: input.status,
        ocr: input.ocr,
        imageRef: input.imageRef,
        suggestedStayId: input.suggestedStayId,
        appliedStayId: input.appliedStayId,
        createdByChatId: input.createdByChatId,
        createdAt: new Date(input.createdAt),
        appliedAt: input.appliedAt ? new Date(input.appliedAt) : null,
      })
      .onConflictDoUpdate({
        target: telegramDocDrafts.id,
        set: {
          status: input.status,
          ocr: input.ocr,
          suggestedStayId: input.suggestedStayId,
          appliedStayId: input.appliedStayId,
          appliedAt: input.appliedAt ? new Date(input.appliedAt) : null,
        },
      });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[hermes-persist] upsertTelegramDocDraftPersist failed", {
      err: msg,
    });
    return { ok: false, error: "HERMES_DOC_PERSIST_FAILED" };
  }
}

export async function upsertTelegramStaffLinkPersist(
  db: Db,
  input: {
    id: string;
    propertyId: string;
    tgUserId: number;
    staffName: string;
    role: string;
    linkedAt: string;
    active: boolean;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    await db
      .insert(telegramStaffLinks)
      .values({
        id: input.id,
        propertyId: input.propertyId,
        tgUserId: input.tgUserId,
        staffName: input.staffName,
        role: input.role,
        linkedAt: new Date(input.linkedAt),
        active: input.active,
      })
      .onConflictDoUpdate({
        target: [telegramStaffLinks.propertyId, telegramStaffLinks.tgUserId],
        set: {
          staffName: input.staffName,
          role: input.role,
          active: input.active,
          linkedAt: new Date(input.linkedAt),
        },
      });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[hermes-persist] upsertTelegramStaffLinkPersist failed", {
      err: msg,
    });
    return { ok: false, error: "HERMES_STAFF_LINK_PERSIST_FAILED" };
  }
}

export async function upsertTelegramTopicPersist(
  db: Db,
  input: {
    id: string;
    propertyId: string;
    chatId: number;
    threadId: number;
    kind: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    await db
      .insert(telegramTopics)
      .values({
        id: input.id,
        propertyId: input.propertyId,
        chatId: input.chatId,
        threadId: input.threadId,
        kind: input.kind,
      })
      .onConflictDoUpdate({
        target: [
          telegramTopics.propertyId,
          telegramTopics.chatId,
          telegramTopics.kind,
        ],
        set: {
          threadId: input.threadId,
          id: input.id,
        },
      });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[hermes-persist] upsertTelegramTopicPersist failed", { err: msg });
    return { ok: false, error: "HERMES_TOPIC_PERSIST_FAILED" };
  }
}

/** Soft-revoke helper for desk revokeChat. */
export async function revokeTelegramChatPersist(
  db: Db,
  input: { id: string; propertyId: string; revokedAt: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db
      .update(telegramChats)
      .set({
        status: "revoked",
        revokedAt: new Date(input.revokedAt),
      })
      .where(
        and(eq(telegramChats.id, input.id), eq(telegramChats.propertyId, input.propertyId)),
      );
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[hermes-persist] revokeTelegramChatPersist failed", { err: msg });
    return { ok: false, error: "HERMES_CHAT_REVOKE_PERSIST_FAILED" };
  }
}
