import { createHash } from "node:crypto";
import { store } from "./memory-store.js";

/** Deterministic UUID v4-shaped key for one sub-step of a command (retry → same key). */
export function derivedIdempotencyKey(baseKey: string, part: string): string {
  const hex = createHash("sha256").update(`${baseKey}:${part}`).digest("hex");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export type MemFolioLine = (typeof store.folioLines)[number];

/**
 * The reversal posted against `original`, if any. Reversals carry kind "reversal" + source link
 * in memory, but after DB hydrate they are "adjustment" rows matched by text and opposite net.
 */
export function findReversalOf(
  lines: readonly MemFolioLine[],
  original: Pick<MemFolioLine, "id" | "folioId" | "description" | "net">,
): MemFolioLine | undefined {
  const prefix = `Reversal · ${original.description} · `;
  return lines.find(
    (l) =>
      l.folioId === original.folioId &&
      ((l.sourceType === "reversal" && l.sourceId === original.id) ||
        (l.description.startsWith(prefix) && Math.abs(l.net + original.net) < 0.005)),
  );
}

export function isReversalLine(line: Pick<MemFolioLine, "sourceType" | "description">): boolean {
  return line.sourceType === "reversal" || line.description.startsWith("Reversal · ");
}
