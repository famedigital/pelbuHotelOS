/**
 * Display-only hotel paper numbers. Ledger serials stay PSFN / INV / PSBN / POS invoice nos.
 * Print format is always `{TENANT}/{DEPT}/{YEAR}/{NNNN}` in caps.
 */
import { displayHotelDocNo, resolveHotelInitial } from "./doc-numbers";

export type PaperDept = "R" | "F" | "B" | "CA" | "CF";

export const PAPER_DEPT_LABEL: Record<PaperDept, string> = {
  R: "Room",
  F: "Food",
  B: "Bar",
  CA: "Cafe",
  CF: "Conference",
};

const DRAFT_TAIL = /\s·\s(draft|not issued)$/i;

export function serialFromStoredDoc(docNo: string | null | undefined): number {
  const raw = (docNo ?? "").replace(DRAFT_TAIL, "").trim();
  if (!raw) return 1;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return 1;
  const n = Number(digits.slice(-5));
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function paperYear(iso?: string | null): number {
  const y = Number((iso ?? "").slice(0, 4));
  if (Number.isFinite(y) && y >= 2000 && y <= 2100) return y;
  return new Date().getFullYear();
}

export function formatPaperDocNo(input: {
  tenant?: string;
  dept: PaperDept;
  year?: number;
  serial?: number | string | null;
  storedDocNo?: string | null;
}): string {
  const tenant = (input.tenant ?? resolveHotelInitial()).replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "HT";
  const year = input.year ?? paperYear();
  const serial =
    typeof input.serial === "number"
      ? input.serial
      : serialFromStoredDoc(
          typeof input.serial === "string" ? input.serial : input.storedDocNo,
        );
  const nnnn = String(Math.max(1, Math.floor(serial))).padStart(4, "0");
  return `${tenant}/${input.dept}/${year}/${nnnn}`;
}

/** Combined stay papers (invoice / proforma / folio) always use the Room department number. */
export function stayPaperDocNo(input: {
  storedDocNo?: string | null;
  issueDateIso?: string | null;
  tenant?: string;
}): string {
  const stored = displayHotelDocNo(input.storedDocNo ?? "") || (input.storedDocNo ?? "");
  return formatPaperDocNo({
    tenant: input.tenant,
    dept: "R",
    year: paperYear(input.issueDateIso),
    storedDocNo: stored,
  });
}

export function ledgerSerialLine(storedDocNo: string | null | undefined): string {
  const shown = displayHotelDocNo(storedDocNo ?? "") || (storedDocNo ?? "").trim();
  return shown;
}
