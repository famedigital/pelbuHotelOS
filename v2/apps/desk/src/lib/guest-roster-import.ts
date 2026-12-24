import ExcelJS from "exceljs";
import type { GuestDocsRowDraft } from "./guest-docs-drafts";

export type RosterImportStay = {
  stayId: string;
  confirmationNo: string;
  roomNumber: string | null;
  guestName: string;
};

export type RosterImportRow = {
  confirmationNo: string;
  roomNumber: string;
  guestName: string;
  passportOrCid: string;
  nationality: string;
  companionName: string;
  companionPassportOrCid: string;
  companionNationality: string;
};

export type RosterImportMatch = {
  stayId: string;
  row: RosterImportRow;
  via: "confirmation" | "room" | "name";
};

export type RosterImportResult = {
  matches: RosterImportMatch[];
  unmatched: RosterImportRow[];
  skipped: Array<{ row: RosterImportRow; reason: string }>;
};

const HEADER_ALIASES: Record<keyof RosterImportRow, string[]> = {
  confirmationNo: ["confirmation", "conf", "confirmation_no", "confirmation no", "conf #", "conf no"],
  roomNumber: ["room", "room_no", "room no", "room number", "rm"],
  guestName: ["guest", "guest name", "name", "full name", "guest_name"],
  passportOrCid: ["passport", "cid", "passport / cid", "passport_or_cid", "passport/cid", "id"],
  nationality: ["nationality", "nation", "country"],
  companionName: ["companion", "companion name", "sharing", "sharing guest"],
  companionPassportOrCid: ["companion passport", "companion cid", "companion_passport"],
  companionNationality: ["companion nationality", "companion_nationality"],
};

function normHeader(raw: string): string {
  return raw.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (typeof value === "object" && "text" in value) {
    const text = (value as { text?: unknown }).text;
    return typeof text === "string" ? text.trim() : "";
  }
  if (typeof value === "object" && "result" in value) {
    return cellText((value as { result?: unknown }).result);
  }
  return String(value).trim();
}

function emptyRow(): RosterImportRow {
  return {
    confirmationNo: "",
    roomNumber: "",
    guestName: "",
    passportOrCid: "",
    nationality: "",
    companionName: "",
    companionPassportOrCid: "",
    companionNationality: "",
  };
}

function mapHeaders(headers: string[]): Partial<Record<keyof RosterImportRow, number>> {
  const mapped: Partial<Record<keyof RosterImportRow, number>> = {};
  headers.forEach((header, index) => {
    const key = normHeader(header);
    (Object.keys(HEADER_ALIASES) as Array<keyof RosterImportRow>).forEach((field) => {
      if (mapped[field] !== undefined) return;
      if (HEADER_ALIASES[field].includes(key)) mapped[field] = index;
    });
  });
  return mapped;
}

function rowFromCells(
  cells: string[],
  mapped: Partial<Record<keyof RosterImportRow, number>>,
): RosterImportRow {
  const row = emptyRow();
  (Object.keys(row) as Array<keyof RosterImportRow>).forEach((field) => {
    const idx = mapped[field];
    if (idx === undefined) return;
    row[field] = cells[idx] ?? "";
  });
  return row;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (ch === "," && !quoted) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseRosterCsv(text: string): RosterImportRow[] {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]!);
  const mapped = mapHeaders(headers);
  if (mapped.passportOrCid === undefined && mapped.guestName === undefined) {
    throw new Error("CSV needs a Guest name or Passport / CID column");
  }
  return lines.slice(1).map((line) => rowFromCells(parseCsvLine(line), mapped));
}

export async function parseRosterWorkbook(buffer: ArrayBuffer, fileName: string): Promise<RosterImportRow[]> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    return parseRosterCsv(new TextDecoder("utf-8").decode(buffer));
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("Workbook has no sheet");
  const matrix: string[][] = [];
  sheet.eachRow((row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cells[col - 1] = cellText(cell.value);
    });
    if (cells.some((c) => c)) matrix.push(cells);
  });
  if (matrix.length < 2) return [];
  const mapped = mapHeaders(matrix[0]!);
  if (mapped.passportOrCid === undefined && mapped.guestName === undefined) {
    throw new Error("Sheet needs a Guest name or Passport / CID column");
  }
  return matrix.slice(1).map((cells) => rowFromCells(cells, mapped));
}

function key(raw: string): string {
  return raw.trim().toLowerCase();
}

export function matchRosterImport(
  rows: RosterImportRow[],
  stays: RosterImportStay[],
): RosterImportResult {
  const used = new Set<string>();
  const matches: RosterImportMatch[] = [];
  const unmatched: RosterImportRow[] = [];
  const skipped: Array<{ row: RosterImportRow; reason: string }> = [];

  const byConf = new Map<string, RosterImportStay[]>();
  const byRoom = new Map<string, RosterImportStay[]>();
  const byName = new Map<string, RosterImportStay[]>();
  for (const stay of stays) {
    const conf = key(stay.confirmationNo);
    if (conf) byConf.set(conf, [...(byConf.get(conf) ?? []), stay]);
    const room = key(stay.roomNumber ?? "");
    if (room) byRoom.set(room, [...(byRoom.get(room) ?? []), stay]);
    const name = key(stay.guestName);
    if (name) byName.set(name, [...(byName.get(name) ?? []), stay]);
  }

  const take = (
    candidates: RosterImportStay[] | undefined,
    via: RosterImportMatch["via"],
    row: RosterImportRow,
  ): boolean => {
    if (!candidates || candidates.length === 0) return false;
    const free = candidates.filter((s) => !used.has(s.stayId));
    if (free.length !== 1) return false;
    const stay = free[0]!;
    used.add(stay.stayId);
    matches.push({ stayId: stay.stayId, row, via });
    return true;
  };

  for (const row of rows) {
    const passport = row.passportOrCid.trim();
    if (passport && passport.length < 4) {
      skipped.push({ row, reason: "Passport / CID must be at least 4 characters" });
      continue;
    }
    if (!row.guestName.trim() && !passport) {
      skipped.push({ row, reason: "Empty guest row" });
      continue;
    }
    if (row.confirmationNo && take(byConf.get(key(row.confirmationNo)), "confirmation", row)) continue;
    if (row.roomNumber && take(byRoom.get(key(row.roomNumber)), "room", row)) continue;
    if (row.guestName && take(byName.get(key(row.guestName)), "name", row)) continue;
    unmatched.push(row);
  }

  return { matches, unmatched, skipped };
}

export function applyRosterImportToDrafts(
  drafts: GuestDocsRowDraft[],
  matches: RosterImportMatch[],
): GuestDocsRowDraft[] {
  const byStay = new Map(matches.map((m) => [m.stayId, m.row]));
  return drafts.map((draft) => {
    const row = byStay.get(draft.stayId);
    if (!row) return draft;
    return {
      ...draft,
      guestName: row.guestName.trim() || draft.guestName,
      passportOrCid: row.passportOrCid.trim() || draft.passportOrCid,
      nationality: row.nationality.trim() || draft.nationality,
      companionName: row.companionName.trim() || draft.companionName,
      companionPassportOrCid:
        row.companionPassportOrCid.trim() || draft.companionPassportOrCid,
      companionNationality:
        row.companionNationality.trim() || draft.companionNationality,
    };
  });
}

export const ROSTER_IMPORT_TEMPLATE_CSV =
  "confirmation,room,guest name,passport,nationality,companion name,companion passport,companion nationality\n";
