import type {
  AgentMarket,
  DuplicateMatch,
  VerifyReadiness,
  RegistryKind,
  RegistryStatus,
  VehicleType,
} from "@hos-v2/domain";
import { API_BASE, newIdempotencyKey, runCommandRaw, sessionBearer, sessionPropertyId } from "./api";

export type RegistryBadgeDto = {
  label: string;
  tone: "verified" | "unverified" | "blocked";
};

export type RegistryProfile = {
  id: string;
  kind: RegistryKind;
  displayName: string;
  legalName: string | null;
  licenseNo: string | null;
  licenseExpiry: string | null;
  plate: string | null;
  vehicleType: VehicleType | null;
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
  market: AgentMarket | null;
  dzongkhag: string | null;
  languages: string[];
  gender: string | null;
  bio: string | null;
  status: RegistryStatus;
  statusReason: string | null;
  badge: RegistryBadgeDto;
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

export type HotelRegistryProfile = RegistryProfile & { hotelRowId: string | null };

export type RegistryFileMeta = {
  id: string;
  docKind: RegistryDocKind;
  mime: string;
  bytes: number;
  uploadedBy?: string;
  createdAt: string;
};

export const REGISTRY_DOC_KINDS = ["photo", "license", "rsta", "insurance", "permit", "other"] as const;
export type RegistryDocKind = (typeof REGISTRY_DOC_KINDS)[number];

export type RegistryDuplicate = DuplicateMatch & { displayName: string; badge?: string };

export type RegistrySubmitInput = {
  kind: RegistryKind;
  displayName: string;
  legalName?: string | null;
  licenseNo?: string | null;
  licenseExpiry?: string | null;
  plate?: string | null;
  vehicleType?: VehicleType | null;
  seats?: number | null;
  model?: string | null;
  rstaExpiry?: string | null;
  insuranceExpiry?: string | null;
  linkedDriverId?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  address?: string | null;
  contactPerson?: string | null;
  market?: AgentMarket | null;
  dzongkhag?: string | null;
  languages?: string[];
  gender?: string | null;
  bio?: string | null;
};

export type RegistrySubmitOutcome =
  | { outcome: "created" | "existing"; profile: RegistryProfile; hotelRowId: string | null; replay: boolean }
  | { outcome: "needs_confirmation"; matches: RegistryDuplicate[] };

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function readJson<T>(res: Response): Promise<Result<T>> {
  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    console.error("[registry] non-JSON response", { status: res.status, err });
    return { ok: false, error: `Server returned HTTP ${res.status}` };
  }
  const obj = body as { ok?: boolean; error?: string };
  if (!res.ok || obj.ok === false) {
    return { ok: false, error: obj.error || `HTTP ${res.status}` };
  }
  return { ok: true, data: body as T };
}

export async function registryFetch<T>(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; token?: string | null; signal?: AbortSignal } = {},
): Promise<Result<T>> {
  const token = init.token === undefined ? sessionBearer() : init.token;
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: init.method ?? "GET",
      signal: init.signal,
      headers: {
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    return await readJson<T>(res);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, error: "ABORTED" };
    }
    console.error("[registry] request failed", { path, err });
    return { ok: false, error: "Network error — registry unreachable" };
  }
}

// ── Hotel side ──

export async function searchRegistry(
  params: { kind?: RegistryKind; q?: string; verifiedOnly?: boolean; limit?: number; offset?: number },
  signal?: AbortSignal,
): Promise<Result<{ total: number; profiles: HotelRegistryProfile[] }>> {
  const qs = new URLSearchParams({ propertyId: sessionPropertyId() });
  if (params.kind) qs.set("kind", params.kind);
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.verifiedOnly) qs.set("verifiedOnly", "1");
  qs.set("limit", String(params.limit ?? 60));
  qs.set("offset", String(params.offset ?? 0));
  return registryFetch(`/v1/registry/search?${qs.toString()}`, { signal });
}

export async function getRegistryProfile(
  id: string,
): Promise<Result<{ profile: RegistryProfile; files: RegistryFileMeta[] }>> {
  return registryFetch(`/v1/registry/profile/${encodeURIComponent(id)}`);
}

export async function submitRegistry(
  input: RegistrySubmitInput,
  opts: { force: boolean; idempotencyKey: string },
): Promise<Result<RegistrySubmitOutcome>> {
  const res = await runCommandRaw<RegistrySubmitOutcome>("registry.submit", {
    ...input,
    force: opts.force,
    idempotencyKey: opts.idempotencyKey,
  });
  if (!res.ok) {
    return { ok: false, error: res.error === "API_UNREACHABLE" ? "Offline — partner not saved. Retry when online." : res.error };
  }
  return res;
}

export async function adoptRegistry(
  profileId: string,
): Promise<Result<{ profile: RegistryProfile; hotelRowId: string | null }>> {
  const res = await runCommandRaw<{ profile: RegistryProfile; hotelRowId: string | null }>("registry.adopt", {
    profileId,
    idempotencyKey: newIdempotencyKey(),
  });
  if (!res.ok) {
    return { ok: false, error: res.error === "API_UNREACHABLE" ? "Offline — not added. Retry when online." : res.error };
  }
  return res;
}

export async function uploadRegistryFile(
  input: { profileId: string; docKind: RegistryDocKind; mime: string; dataBase64: string },
  scope: { platformToken: string } | { hotel: true },
): Promise<Result<{ fileId: string; deduped: boolean }>> {
  if ("platformToken" in scope) {
    return registryFetch("/v1/superadmin/registry/files", {
      method: "POST",
      body: input,
      token: scope.platformToken,
    });
  }
  return registryFetch("/v1/registry/files", { method: "POST", body: input });
}

/** Authorized file → object URL (img/pdf cannot send a Bearer header themselves). */
export async function fetchRegistryFileUrl(fileId: string, token: string | null): Promise<Result<string>> {
  try {
    const res = await fetch(`${API_BASE}/v1/registry/files/${encodeURIComponent(fileId)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return { ok: false, error: res.status === 404 ? "File not available" : `HTTP ${res.status}` };
    const blob = await res.blob();
    return { ok: true, data: URL.createObjectURL(blob) };
  } catch (err) {
    console.error("[registry] file fetch failed", { fileId, err });
    return { ok: false, error: "Could not load file" };
  }
}

const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const IMAGE_MAX_EDGE = 1600;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("File read failed"));
    reader.onload = () => {
      const s = String(reader.result ?? "");
      resolve(s.slice(s.indexOf(",") + 1));
    };
    reader.readAsDataURL(blob);
  });
}

async function downscaleImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("Image encode failed");
  return blob;
}

/** Photos/scans → JPEG ≤1600px; PDFs pass through. Enforces the 3 MB server cap client-side. */
export async function prepareRegistryUpload(
  file: File,
  docKind: RegistryDocKind,
): Promise<Result<{ mime: string; dataBase64: string }>> {
  const isPdf = file.type === "application/pdf";
  const isImage = file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/webp";
  if (!isPdf && !isImage) return { ok: false, error: "Use a JPEG, PNG, WebP photo or a PDF" };
  if (docKind === "photo" && isPdf) return { ok: false, error: "Profile photo must be an image" };
  try {
    const blob = isImage ? await downscaleImage(file) : file;
    if (blob.size > MAX_UPLOAD_BYTES) return { ok: false, error: "File is larger than 3 MB — compress it and retry" };
    return { ok: true, data: { mime: isImage ? "image/jpeg" : "application/pdf", dataBase64: await blobToBase64(blob) } };
  } catch (err) {
    console.error("[registry] prepare upload failed", { name: file.name, err });
    return { ok: false, error: "Could not read that file" };
  }
}

// ── Platform (Innora SuperAdmin) side ──

const PLATFORM_TOKEN_KEY = "hos.platformAdminJwt";

export function readPlatformToken(): string | null {
  try {
    return sessionStorage.getItem(PLATFORM_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function storePlatformToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(PLATFORM_TOKEN_KEY, token);
    else sessionStorage.removeItem(PLATFORM_TOKEN_KEY);
  } catch (err) {
    console.error("[registry] platform token storage failed", err);
  }
}

export type PlatformStaffDto = { id: string; email: string; displayName: string };

export async function platformLogin(
  email: string,
  password: string,
): Promise<Result<{ token: string; staff: PlatformStaffDto }>> {
  return registryFetch("/v1/auth/platform/login", { method: "POST", body: { email, password }, token: null });
}

export async function platformMe(token: string): Promise<Result<{ staff: PlatformStaffDto }>> {
  return registryFetch("/v1/superadmin/me", { token });
}

export type QueueProfile = RegistryProfile & {
  submittedByPropertyName: string | null;
  hotelsUsing: number;
  fileCount: number;
};

export type QueueCount = { kind: RegistryKind; status: RegistryStatus; n: number };

export async function fetchRegistryQueue(
  token: string,
  params: { status?: RegistryStatus; kind?: RegistryKind; q?: string; limit?: number; offset?: number },
  signal?: AbortSignal,
): Promise<Result<{ total: number; counts: QueueCount[]; profiles: QueueProfile[] }>> {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.kind) qs.set("kind", params.kind);
  if (params.q?.trim()) qs.set("q", params.q.trim());
  qs.set("limit", String(params.limit ?? 50));
  qs.set("offset", String(params.offset ?? 0));
  return registryFetch(`/v1/superadmin/registry/queue?${qs.toString()}`, { token, signal });
}

export type PlatformProfileDetail = {
  profile: RegistryProfile;
  readiness: VerifyReadiness;
  files: RegistryFileMeta[];
  events: Array<{
    action: string;
    actor: string;
    actorRole: string;
    propertyName: string | null;
    payload: unknown;
    createdAt: string;
  }>;
  hotels: Array<{ propertyId: string; name: string; slug: string }>;
  duplicates: RegistryDuplicate[];
};

export async function fetchPlatformProfile(token: string, id: string): Promise<Result<PlatformProfileDetail>> {
  return registryFetch(`/v1/superadmin/registry/profile/${encodeURIComponent(id)}`, { token });
}

export type PlatformProfilePatch = Partial<Omit<RegistrySubmitInput, "kind"> & { internalNotes: string | null }>;

export async function updatePlatformProfile(
  token: string,
  id: string,
  patch: PlatformProfilePatch,
): Promise<Result<{ ok: true }>> {
  return registryFetch(`/v1/superadmin/registry/profile/${encodeURIComponent(id)}/update`, {
    method: "POST",
    body: patch,
    token,
  });
}

export type RegistryAction = "verify" | "reject" | "suspend" | "reinstate" | "merge";

export async function actOnProfile(
  token: string,
  id: string,
  input: { action: RegistryAction; reason?: string; mergeIntoId?: string; idempotencyKey: string },
): Promise<Result<{ status: RegistryStatus | null; replay: boolean }>> {
  return registryFetch(`/v1/superadmin/registry/profile/${encodeURIComponent(id)}/action`, {
    method: "POST",
    body: input,
    token,
  });
}

export async function createPlatformProfile(
  token: string,
  input: RegistrySubmitInput & { internalNotes?: string | null },
): Promise<Result<{ profileId: string }>> {
  return registryFetch("/v1/superadmin/registry/create", { method: "POST", body: input, token });
}
