/**
 * Server-backed rate sheet links (short /r/:code with tenant link preview) and the hotel logo upload.
 * Links freeze the sheet as quoted so anyone can open them without a desk session.
 */
import { apiAbsoluteUrl, newIdempotencyKey, runCommandRaw, sessionBearer, sessionPropertyId } from "./api";
import type { MealPlan, Season } from "./commercial-store";
import type { RateShareAudience, RateSheetPack } from "./rate-sheet-share";

export type ShareLinkCreated = {
  code: string;
  url: string;
  expiresAt: string;
  mouCode: string | null;
};

export async function createRateShareLink(input: {
  audience: RateShareAudience;
  season: Season;
  mealPlan: MealPlan;
  agentId?: string | null;
  pack: RateSheetPack;
  idempotencyKey: string;
}): Promise<{ ok: true; link: ShareLinkCreated } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active hotel" };
  const res = await runCommandRaw<{ code: string; path: string; expiresAt: string; mouCode: string | null }>(
    "rates.shareCreate",
    {
      propertyId,
      audience: input.audience,
      season: input.season,
      mealPlan: input.mealPlan,
      agentId: input.agentId ?? null,
      pack: input.pack,
      idempotencyKey: input.idempotencyKey,
    },
  );
  if (!res.ok) return { ok: false, error: res.error === "API_UNREACHABLE" ? "Offline — links need the server" : res.error };
  return {
    ok: true,
    link: {
      code: res.data.code,
      url: `${window.location.origin}${res.data.path}`,
      expiresAt: res.data.expiresAt,
      mouCode: res.data.mouCode,
    },
  };
}

export type PublicSheet =
  | {
      kind: "sheet";
      audience: RateShareAudience;
      title: string;
      propertyName: string;
      expiresAt: string;
      signedBy: string | null;
      pack: RateSheetPack;
    }
  | {
      kind: "mou_gate";
      title: string;
      propertyName: string;
      agentName: string;
      contactHint: string;
      locked: boolean;
      expiresAt: string;
    }
  | { kind: "needs_sign" }
  | { kind: "error"; error: string; status: number };

type SheetBody = {
  ok: boolean;
  error?: string;
  audience?: RateShareAudience;
  requiresVerify?: boolean;
  needsSign?: boolean;
  title?: string;
  propertyName?: string;
  expiresAt?: string;
  signedBy?: string | null;
  pack?: RateSheetPack;
  agentName?: string;
  contactHint?: string;
  locked?: boolean;
  attemptsLeft?: number;
};

function toSheet(status: number, body: SheetBody): PublicSheet {
  if (!body.ok) {
    const left = typeof body.attemptsLeft === "number" ? ` · ${body.attemptsLeft} tries left` : "";
    return { kind: "error", status, error: `${body.error ?? "Link unavailable"}${left}` };
  }
  if (body.needsSign) return { kind: "needs_sign" };
  if (body.requiresVerify) {
    return {
      kind: "mou_gate",
      title: body.title ?? "MoU rates",
      propertyName: body.propertyName ?? "",
      agentName: body.agentName ?? "",
      contactHint: body.contactHint ?? "",
      locked: Boolean(body.locked),
      expiresAt: body.expiresAt ?? "",
    };
  }
  if (!body.pack) return { kind: "error", status: 500, error: "Rate sheet is empty" };
  return {
    kind: "sheet",
    audience: body.audience ?? "public_b2b",
    title: body.title ?? "Rate sheet",
    propertyName: body.propertyName ?? body.pack.brand.name,
    expiresAt: body.expiresAt ?? "",
    signedBy: body.signedBy ?? null,
    pack: body.pack,
  };
}

async function publicCall(path: string, init?: RequestInit): Promise<PublicSheet> {
  try {
    const res = await fetch(apiAbsoluteUrl(path), {
      ...init,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
    const body = (await res.json().catch(() => ({ ok: false, error: "Unexpected server reply" }))) as SheetBody;
    return toSheet(res.status, body);
  } catch (err) {
    console.error("[rate-share] public call failed", { path, err });
    return { kind: "error", status: 0, error: "No connection — check the network and retry" };
  }
}

export function openPublicSheet(code: string): Promise<PublicSheet> {
  return publicCall(`/v1/rate-share/${encodeURIComponent(code)}`);
}

export function unlockMouSheet(
  code: string,
  input: { contact: string; code: string; signerName?: string },
): Promise<PublicSheet> {
  return publicCall(`/v1/rate-share/${encodeURIComponent(code)}/unlock`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

const LOGO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type LogoMime = (typeof LOGO_TYPES)[number];

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ""));
    r.onerror = () => reject(r.error ?? new Error("Could not read file"));
    r.readAsDataURL(file);
  });
}

async function brandCall(path: string, body: Record<string, unknown>): Promise<{ ok: true; logoUrl?: string } | { ok: false; error: string }> {
  const bearer = sessionBearer();
  if (!bearer) return { ok: false, error: "Sign in again to change the logo" };
  try {
    const res = await fetch(apiAbsoluteUrl(path), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${bearer}` },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({ ok: false, error: "Unexpected server reply" }))) as {
      ok: boolean;
      error?: string;
      logoUrl?: string;
      bankQrUrl?: string;
    };
    if (!res.ok || !json.ok) return { ok: false, error: json.error ?? `Request failed (${res.status})` };
    return { ok: true, logoUrl: json.logoUrl ?? json.bankQrUrl };
  } catch (err) {
    console.error("[brand] logo request failed", { path, err });
    return { ok: false, error: "No connection — logo not saved" };
  }
}

export async function uploadPropertyLogo(file: File): Promise<{ ok: true; logoUrl: string } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active hotel" };
  if (!LOGO_TYPES.includes(file.type as LogoMime)) return { ok: false, error: "Use a PNG, JPEG or WebP image" };
  if (file.size > 1024 * 1024) return { ok: false, error: "Logo must be under 1 MB" };
  let dataBase64: string;
  try {
    dataBase64 = await readAsDataUrl(file);
  } catch (err) {
    console.error("[brand] read logo failed", err);
    return { ok: false, error: "Could not read the file" };
  }
  const res = await brandCall("/v1/brand/logo", {
    propertyId,
    mime: file.type,
    dataBase64,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return res;
  if (!res.logoUrl) return { ok: false, error: "Server did not return the logo link" };
  return { ok: true, logoUrl: res.logoUrl };
}

export async function removePropertyLogo(): Promise<{ ok: true } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active hotel" };
  const res = await brandCall("/v1/brand/logo/remove", { propertyId });
  return res.ok ? { ok: true } : res;
}

export async function uploadPropertyBankQr(file: File): Promise<{ ok: true; bankQrUrl: string } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active hotel" };
  if (!LOGO_TYPES.includes(file.type as LogoMime)) return { ok: false, error: "Use a PNG, JPEG or WebP image" };
  if (file.size > 1024 * 1024) return { ok: false, error: "QR must be under 1 MB" };
  let dataBase64: string;
  try {
    dataBase64 = await readAsDataUrl(file);
  } catch (err) {
    console.error("[brand] read bank QR failed", err);
    return { ok: false, error: "Could not read the file" };
  }
  const res = await brandCall("/v1/brand/bank-qr", {
    propertyId,
    mime: file.type,
    dataBase64,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) return res;
  if (!res.logoUrl) return { ok: false, error: "Server did not return the QR link" };
  return { ok: true, bankQrUrl: res.logoUrl };
}

export async function removePropertyBankQr(): Promise<{ ok: true } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active hotel" };
  const res = await brandCall("/v1/brand/bank-qr/remove", { propertyId });
  return res.ok ? { ok: true } : res;
}

/** Uploaded logos are API paths; local dev serves the API on another origin. */
export function resolveLogoSrc(logoUrl: string): string {
  if (!logoUrl) return "";
  return logoUrl.startsWith("/v1/") ? apiAbsoluteUrl(logoUrl).toString() : logoUrl;
}
