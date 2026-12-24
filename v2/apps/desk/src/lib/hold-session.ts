/**
 * Hold tokens for this browser tab. A room hold belongs to the desk session
 * that tapped it, so the same staff login on a second device still sees the
 * room as taken.
 */

const KEY = "hos.v2.desk.holdTokens";

export type DeskHoldSession = {
  token: string;
  deskRoomId: string;
};

function readAll(): DeskHoldSession[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is DeskHoldSession => {
      if (!row || typeof row !== "object") return false;
      const rec = row as { token?: unknown; deskRoomId?: unknown };
      return typeof rec.token === "string" && rec.token.length > 0 && typeof rec.deskRoomId === "string";
    });
  } catch (err) {
    console.error("[hold-session] read failed", err);
    return [];
  }
}

function writeAll(rows: DeskHoldSession[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(rows));
  } catch (err) {
    console.error("[hold-session] write failed", err);
  }
}

export function rememberDeskHold(token: string, deskRoomId: string): void {
  const next = readAll().filter((row) => row.token !== token && row.deskRoomId !== deskRoomId);
  next.push({ token, deskRoomId });
  writeAll(next);
}

export function forgetDeskHold(token: string): void {
  writeAll(readAll().filter((row) => row.token !== token));
}

export function deskHoldTokens(): string[] {
  return readAll().map((row) => row.token);
}

export function holdTokenForDeskRoom(deskRoomId: string): string | null {
  return readAll().find((row) => row.deskRoomId === deskRoomId)?.token ?? null;
}
