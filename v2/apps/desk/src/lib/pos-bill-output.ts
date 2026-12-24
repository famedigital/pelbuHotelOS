/**
 * POS bill delivery after a successful tender: A4 print, 80mm thermal, or WhatsApp.
 * Money is already settled on the server before this runs.
 */
import { toast } from "sonner";
import {
  buildGuestCheckText,
  printGuestCheck,
  type GuestCheckSlipInput,
  type PosBillPaper,
} from "./pos-thermal-print";

export const POS_BILL_PAPERS: Array<{ id: PosBillPaper; label: string }> = [
  { id: "a4", label: "A4" },
  { id: "thermal", label: "Thermal" },
  { id: "whatsapp", label: "WhatsApp" },
];

const LAST_PAPER_KEY = "hos.v2.pos.billPaper";

export type PosBillDelivery =
  | { ok: true }
  | { ok: false; error: string; whatsappUrl?: string };

export function parsePosBillPaper(raw: string | null | undefined): PosBillPaper {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "a4" || v === "thermal" || v === "whatsapp") return v;
  return "thermal";
}

export function readLastPosBillPaper(): PosBillPaper {
  try {
    return parsePosBillPaper(sessionStorage.getItem(LAST_PAPER_KEY));
  } catch (err) {
    console.error("[pos-bill] last paper unavailable", err);
    return "thermal";
  }
}

export function writeLastPosBillPaper(paper: PosBillPaper): void {
  try {
    sessionStorage.setItem(LAST_PAPER_KEY, paper);
  } catch (err) {
    console.error("[pos-bill] could not remember paper", err);
  }
}

/** Bhutan 8-digit mobiles become 975…; other numbers keep their country digits. */
export function whatsappPhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 8) return `975${digits}`;
  return digits;
}

export function whatsappBillUrl(phone: string, text: string): string {
  const digits = whatsappPhoneDigits(phone);
  const q = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${q}` : `https://wa.me/?text=${q}`;
}

export function shareGuestCheckWhatsApp(input: GuestCheckSlipInput, phone: string): PosBillDelivery {
  const url = whatsappBillUrl(phone, buildGuestCheckText(input));
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) {
    return {
      ok: false,
      error: "WhatsApp did not open. Tap Send WhatsApp to share the bill.",
      whatsappUrl: url,
    };
  }
  return { ok: true };
}

export function deliverPosBill(
  input: GuestCheckSlipInput,
  paper: PosBillPaper,
  whatsappPhone?: string | null,
): PosBillDelivery {
  writeLastPosBillPaper(paper);
  if (paper === "whatsapp") {
    const shared = shareGuestCheckWhatsApp(input, whatsappPhone ?? "");
    if (!shared.ok) return shared;
    toast.success("WhatsApp bill ready");
    return { ok: true };
  }
  printGuestCheck({ ...input, paper });
  return { ok: true };
}
