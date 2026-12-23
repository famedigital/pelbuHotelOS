/**
 * Shrink a camera photo on-device before upload / OCR: long edge ≤ maxEdge, JPEG.
 * Keeps phone photos (3–8 MB) to a few hundred KB so they fit the API body limit.
 */
export type CompressedImage = {
  mime: string;
  dataBase64: string;
  bytes: number;
  originalBytes: number;
  compressed: boolean;
};

export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest <= 0) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

export async function compressImageFile(
  file: File,
  opts: { maxEdge?: number; quality?: number } = {},
): Promise<CompressedImage> {
  const maxEdge = opts.maxEdge ?? 1600;
  const quality = opts.quality ?? 0.72;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (err) {
    console.warn("[image-compress] browser cannot decode this image; sending original", {
      type: file.type,
      err: err instanceof Error ? err.message : String(err),
    });
    return {
      mime: file.type || "image/jpeg",
      dataBase64: await blobToBase64(file),
      bytes: file.size,
      originalBytes: file.size,
      compressed: false,
    };
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("Canvas 2D unavailable for image compression");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, width, height);
    g.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Image compression produced no data"))),
        "image/jpeg",
        quality,
      ),
    );
    const useOriginal = blob.size >= file.size && /^image\/(jpeg|png|webp)$/.test(file.type);
    const out = useOriginal ? file : blob;
    return {
      mime: useOriginal ? file.type : "image/jpeg",
      dataBase64: await blobToBase64(out),
      bytes: out.size,
      originalBytes: file.size,
      compressed: !useOriginal,
    };
  } finally {
    bitmap.close();
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
