import { createHash } from "node:crypto";

export type CloudinaryConfig = { cloudName: string; apiKey: string; apiSecret: string };

export type CloudinaryUpload = {
  publicId: string;
  version: number;
  format: string;
  bytes: number;
  width: number | null;
  height: number | null;
};

export class CloudinaryError extends Error {
  constructor(
    message: string,
    readonly code: "NOT_CONFIGURED" | "UPLOAD_FAILED" | "DESTROY_FAILED",
  ) {
    super(message);
    this.name = "CloudinaryError";
  }
}

/** Guest ID / SDF photos: long edge ≤ 1200px, lowest auto quality, JPEG, metadata stripped. */
export const GUEST_DOC_INCOMING_TRANSFORMATION = "c_limit,w_1200,h_1200/q_auto:low";
export const GUEST_DOC_THUMB_TRANSFORMATION = "c_fill,g_auto,w_240,h_320/q_auto:low";

export function readCloudinaryConfig(env: NodeJS.ProcessEnv = process.env): CloudinaryConfig | null {
  const cloudName = env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = env.CLOUDINARY_API_SECRET?.trim();
  if (cloudName && apiKey && apiSecret) return { cloudName, apiKey, apiSecret };
  const url = env.CLOUDINARY_URL?.trim();
  if (!url) return null;
  const m = /^cloudinary:\/\/([^:]+):([^@]+)@([^/?#]+)/.exec(url);
  if (!m) return null;
  return { apiKey: decodeURIComponent(m[1]!), apiSecret: decodeURIComponent(m[2]!), cloudName: m[3]! };
}

/** Cloudinary API request signature: sha1 of sorted `k=v&…` (non-empty values) + secret. */
export function signParams(params: Record<string, string | number>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== "" && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

/** Signed delivery URL for `type=authenticated` assets (signature excludes the version). */
export function signedImageUrl(
  cfg: CloudinaryConfig,
  asset: { publicId: string; version: number; format: string },
  transformation?: string,
): string {
  const source = `${asset.publicId}.${asset.format}`;
  const toSign = [transformation, source].filter(Boolean).join("/");
  const sig = createHash("sha1")
    .update(toSign + cfg.apiSecret)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .slice(0, 8);
  return [
    `https://res.cloudinary.com/${cfg.cloudName}/image/authenticated`,
    `s--${sig}--`,
    transformation,
    `v${asset.version}`,
    source,
  ]
    .filter(Boolean)
    .join("/");
}

export async function uploadAuthenticatedImage(
  cfg: CloudinaryConfig,
  input: { dataBase64: string; mime: string; folder: string; transformation: string },
): Promise<CloudinaryUpload> {
  const params: Record<string, string | number> = {
    folder: input.folder,
    format: "jpg",
    timestamp: Math.floor(Date.now() / 1000),
    transformation: input.transformation,
    type: "authenticated",
  };
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) form.set(k, String(v));
  form.set("file", `data:${input.mime};base64,${input.dataBase64}`);
  form.set("api_key", cfg.apiKey);
  form.set("signature", signParams(params, cfg.apiSecret));

  let res: Response;
  try {
    res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new CloudinaryError(
      `Cloudinary unreachable: ${err instanceof Error ? err.message : String(err)}`,
      "UPLOAD_FAILED",
    );
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body || typeof body.public_id !== "string") {
    const msg =
      (body?.error as { message?: string } | undefined)?.message ?? `HTTP ${res.status}`;
    throw new CloudinaryError(`Cloudinary upload failed: ${msg}`, "UPLOAD_FAILED");
  }
  return {
    publicId: body.public_id,
    version: Number(body.version) || 0,
    format: typeof body.format === "string" ? body.format : "jpg",
    bytes: Number(body.bytes) || 0,
    width: typeof body.width === "number" ? body.width : null,
    height: typeof body.height === "number" ? body.height : null,
  };
}

export async function destroyAuthenticatedImage(cfg: CloudinaryConfig, publicId: string): Promise<void> {
  const params = { public_id: publicId, timestamp: Math.floor(Date.now() / 1000), type: "authenticated" };
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) form.set(k, String(v));
  form.set("api_key", cfg.apiKey);
  form.set("signature", signParams(params, cfg.apiSecret));
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/destroy`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new CloudinaryError(`Cloudinary destroy failed: HTTP ${res.status}`, "DESTROY_FAILED");
  }
}
