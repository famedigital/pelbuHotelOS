import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import { Button, FieldInput, useIsPhone } from "@hos-v2/ui";
import { Mail, MessageCircle, Printer, X } from "lucide-react";
import { billingModeAllowsTaxInvoice } from "../lib/billing-mode";
import {
  BILLING_MODE_LABEL,
  canIssueTaxInvoice,
  folioTotals,
  nightsBetween,
  roomTypeNameForStay,
  stayBillingMode,
  useFrontOfficeStore,
  type FolioStream,
  type Stay,
} from "../lib/front-office-store";
import { useExtrasStore } from "../lib/extras-store";
import { missingPrintProfileFields, useSettingsStore } from "../lib/settings-store";
import { stayModalPortalTarget } from "../lib/stay-modal-root";
import {
  displayHotelDocNo,
  peekNextFolioNo,
  peekNextInvoiceNo,
} from "../lib/doc-numbers";
import { readDeskProperty, readDeskStaff } from "../lib/desk-session";
import { stayMealPrintRates, useCommercialStore } from "../lib/commercial-store";
import { stayPax } from "../lib/stay-pax";
import { withOccupancyLabel } from "../lib/stay-occupancy";
import { isPunatshangchuCottagesPaper } from "../lib/punatshangchu-invoice";
import { billGuestDetails, buildStayBillSections, stripStayRoomIndexSuffix } from "../lib/bill-sections";
import { hotelLetterheadFromStore } from "../lib/hotel-letterhead";
import { ledgerSerialLine, stayPaperDocNo } from "../lib/paper-numbers";
import { useStayFnb } from "../lib/stay-logistics-remote";
import { HotelStayBillSheet } from "./HotelStayBillSheet";

type PaperKind = "tax" | "proforma" | "folio";
type PaperSize = "a4" | "thermal";

const KIND_LABEL: Record<PaperKind, string> = {
  tax: "Tax invoice",
  proforma: "Proforma",
  folio: "Folio",
};

function draftDocNo(stay: Stay, kind: PaperKind) {
  if (kind === "folio") {
    if (stay.folioNo) return displayHotelDocNo(stay.folioNo);
    return `${displayHotelDocNo(peekNextFolioNo())} · draft`;
  }
  if (kind === "proforma") {
    const base = displayHotelDocNo(stay.folioNo ?? peekNextFolioNo());
    return `${base.replace("FN", "PRF")} · draft`;
  }
  if (stay.taxInvoiceNo) return displayHotelDocNo(stay.taxInvoiceNo);
  return `${displayHotelDocNo(peekNextInvoiceNo())} · draft`;
}

export function InvoiceModal({
  open,
  stay,
  stream = "master",
  onClose,
  autoPrint = false,
  initialKind,
}: {
  open: boolean;
  stay: Stay | null;
  stream?: FolioStream;
  onClose: () => void;
  /** Fire window.print once after open (partner portal Print action). */
  autoPrint?: boolean;
  /** FastBook confirmation opens Proforma, not the default folio. */
  initialKind?: PaperKind;
}) {
  const hotelName = useSettingsStore((s) => s.hotelName);
  const agents = useCommercialStore((s) => s.agents);
  const ensureFolioNo = useFrontOfficeStore((s) => s.ensureFolioNo);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const stays = useFrontOfficeStore((s) => s.stays);
  const missingProfile = useSettingsStore(() => missingPrintProfileFields().join(", "));
  const scRate = useSettingsStore((s) => s.scRate);
  const bstRate = useSettingsStore((s) => s.bstRate);
  const scEnabled = useSettingsStore((s) => s.scEnabled);
  const bstEnabled = useSettingsStore((s) => s.bstEnabled);
  const issueStayTaxInvoice = useExtrasStore((s) => s.issueStayTaxInvoice);
  const peekGaplessDocNo = useExtrasStore((s) => s.peekGaplessDocNo);
  const isPhone = useIsPhone();
  const reduceMotion = useReducedMotion();
  const chromeRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<PaperKind>("folio");
  const [size, setSize] = useState<PaperSize>("a4");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [sendOpen, setSendOpen] = useState(false);

  function setLiquidPoint(
    el: HTMLElement | null,
    clientX: number,
    clientY: number,
  ) {
    if (!el || reduceMotion) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    const mx = ((clientX - r.left) / r.width) * 100;
    const my = ((clientY - r.top) / r.height) * 100;
    el.style.setProperty("--lm-mx", `${mx.toFixed(1)}%`);
    el.style.setProperty("--lm-my", `${my.toFixed(1)}%`);
  }

  function onLiquidPointer(e: ReactPointerEvent<HTMLElement>) {
    setLiquidPoint(e.currentTarget, e.clientX, e.clientY);
  }

  function onStageScroll(e: React.UIEvent<HTMLDivElement>) {
    if (reduceMotion) return;
    const t = e.currentTarget;
    const max = Math.max(1, t.scrollHeight - t.clientHeight);
    const deg = (t.scrollTop / max) * 360;
    const flow = `${deg.toFixed(1)}deg`;
    chromeRef.current?.style.setProperty("--lm-flow", flow);
    dockRef.current?.style.setProperty("--lm-flow", flow);
    const my = 18 + (t.scrollTop / max) * 64;
    chromeRef.current?.style.setProperty("--lm-my", `${my.toFixed(1)}%`);
  }

  const activeStay = stay;
  const billingMode = activeStay ? stayBillingMode(activeStay) : "standard";
  const taxGate = activeStay ? canIssueTaxInvoice(activeStay) : null;
  const taxIssued = Boolean(activeStay?.taxInvoiceNo);

  useEffect(() => {
    if (!open || !activeStay) return;
    if (taxIssued) setKind("tax");
    else if (initialKind) setKind(initialKind);
    else if (billingMode !== "standard") setKind("folio");
    else setKind("folio");
  }, [open, activeStay?.id, billingMode, taxIssued, initialKind]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !autoPrint || !activeStay) return;
    const t = window.setTimeout(() => {
      try {
        if (!activeStay.folioNo) {
          const res = useFrontOfficeStore
            .getState()
            .ensureFolioNo(activeStay.id);
          if (!res.ok) {
            console.error("[invoice] autoPrint ensureFolioNo", res.error);
            toast.error(res.error);
            return;
          }
        }
        window.print();
      } catch (err) {
        console.error("[invoice] autoPrint", err);
      }
    }, 280);
    return () => window.clearTimeout(t);
  }, [open, autoPrint, activeStay?.id]);

  const totals = useMemo(
    () => (activeStay ? folioTotals(activeStay, stream) : null),
    [activeStay, stream],
  );
  const lines = useMemo(
    () =>
      activeStay
        ? activeStay.folioLines
            .filter((l) => !l.voided && l.stream === stream)
            .sort((a, b) => a.postedAt.localeCompare(b.postedAt))
        : [],
    [activeStay, stream],
  );
  const stayFnb = useStayFnb(activeStay?.id, activeStay?.folioLines.length ?? 0);

  if (!open || !activeStay || !totals) return null;
  const paper: Stay = activeStay;

  const chargeLines = lines.filter((l) => l.kind !== "payment");
  const agentBill =
    (stream === "master" || paper.source === "agent") &&
    Boolean(paper.agencyName?.trim());
  const nextFiscalHint = peekGaplessDocNo(agentBill ? "PSBN" : "INV");
  const number =
    kind === "tax" && taxIssued
      ? paper.taxInvoiceNo!
      : kind === "tax" && !taxIssued
        ? `${nextFiscalHint} · not issued`
        : draftDocNo(paper, kind);

  function allocateFolioIfNeeded(): boolean {
    if (kind !== "folio" && kind !== "proforma") return true;
    if (paper.folioNo) return true;
    const res = ensureFolioNo(paper.id);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    return true;
  }
  const nights = nightsBetween(paper.checkIn, paper.checkOut);
  const scPct = scEnabled ? Math.round(scRate * 100) : 0;
  const gstPct = bstEnabled ? Math.round(bstRate * 100) : 0;
  const guestPrintName = stripStayRoomIndexSuffix(paper.guestName) || paper.guestName;
  const billTo =
    agentBill && paper.agencyName ? paper.agencyName : guestPrintName;
  const roomLabel = withOccupancyLabel(paper.roomNumber ?? "—", paper.adults);
  const emailValue = email || paper.guestEmail || "";
  const whatsappValue = whatsapp || paper.guestPhone || "";
  const deskProperty = readDeskProperty();
  const punaPaper = isPunatshangchuCottagesPaper({
    slug: deskProperty?.slug,
    name: hotelName || deskProperty?.name,
  });
  const agentContact =
    agents.find(
      (agent) =>
        agent.name.trim().toLowerCase() ===
        (paper.agencyName ?? "").trim().toLowerCase(),
    )?.contact ?? "";
  const punaIssueIso =
    paper.taxInvoiceAt ?? new Date().toISOString().slice(0, 10);
  const punaTitle =
    kind === "tax" ? "TAX INVOICE" : kind === "proforma" ? "PROFORMA" : "FOLIO";
  const letterhead = hotelLetterheadFromStore();
  const paperNo = stayPaperDocNo({
    storedDocNo: number,
    issueDateIso: punaIssueIso,
  });
  const roomCategory = roomTypeNameForStay(rooms, paper);
  const groupRoomCount = paper.groupId
    ? stays.filter(
        (s) =>
          s.groupId === paper.groupId &&
          !["cancelled", "no_show"].includes(s.status),
      ).length
    : 0;
  const billSections = buildStayBillSections({
    stay: {
      guestName: guestPrintName,
      checkIn: paper.checkIn,
      checkOut: paper.checkOut,
      nationality: paper.nationality || "—",
      nights,
      roomNumber: paper.roomNumber,
      roomCategory,
      adults: paper.adults,
      pax: stayPax(paper),
      mealRates: stayMealPrintRates(paper),
    },
    lines: chargeLines,
    fnbOrders: stayFnb.data?.orders ?? [],
  });

  function run(label: string, fn: () => boolean | void) {
    start(() => {
      try {
        const ok = fn();
        if (ok === false) return;
        const stayNow =
          useFrontOfficeStore.getState().stays.find((s) => s.id === paper.id) ??
          paper;
        const shown =
          kind === "tax" && stayNow.taxInvoiceNo
            ? stayNow.taxInvoiceNo
            : (stayNow.folioNo ?? number);
        toast.success(`${label} · ${shown}`);
      } catch (err) {
        console.error("[invoice]", label, err);
        toast.error(err instanceof Error ? err.message : `${label} failed`);
      }
    });
  }

  function issueTax() {
    start(() => {
      void (async () => {
        const res = await issueStayTaxInvoice(paper.id);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Tax invoice created · ${res.doc.docNo}`, {
          description:
            res.doc.kind === "PSBN"
              ? "Agent city ledger · gapless PSBN"
              : "Guest fiscal INV · gapless sequence",
        });
        setKind("tax");
      })();
    });
  }

  const printBlocked = kind === "tax" && !taxIssued;
  const billingHint =
    billingMode === "complementary"
      ? "Complementary / FOC — folio & proforma only. Tax invoice blocked."
      : billingMode === "no_bill"
        ? "No-bill stay — operational paper only. Tax invoice blocked."
        : billingMode === "room_foc" && !taxIssued
          ? "Room FOC — room Nu 0, meal plan charged. Tax invoice allowed on meals."
        : taxIssued
          ? `Fiscal tax invoice on file · ${activeStay.taxInvoiceNo}`
          : "Tax invoice optional — create only when this stay needs a fiscal bill.";

  function kindPills(layoutKey: string) {
    return (
      <div className="hos-liquid-segment">
        {(["folio", "proforma", "tax"] as PaperKind[]).map((k) => {
          const taxBlocked =
            k === "tax" && !billingModeAllowsTaxInvoice(billingMode) && !taxIssued;
          const active = kind === k;
          return (
            <button
              key={k}
              type="button"
              disabled={taxBlocked}
              data-active={active}
              title={
                taxBlocked
                  ? taxGate && !taxGate.ok
                    ? taxGate.error
                    : "Tax invoice not allowed for this billing mode"
                  : undefined
              }
              onClick={() => setKind(k)}
              className="hos-liquid-segment__btn disabled:cursor-not-allowed disabled:opacity-35"
            >
              {active && !reduceMotion ? (
                <motion.span
                  layoutId={`fiscal-kind-${layoutKey}`}
                  className="hos-liquid-segment__pill"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              ) : active ? (
                <span className="hos-liquid-segment__pill" />
              ) : null}
              <span className="relative z-[1]">
                {KIND_LABEL[k]}
                {k === "tax" && taxIssued ? " ✓" : ""}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  function sizePills(layoutKey: string) {
    return (
      <div className="hos-liquid-segment">
        {(["a4", "thermal"] as PaperSize[]).map((s) => {
          const active = size === s;
          return (
            <button
              key={s}
              type="button"
              data-active={active}
              data-tone="brass"
              onClick={() => setSize(s)}
              className="hos-liquid-segment__btn"
            >
              {active && !reduceMotion ? (
                <motion.span
                  layoutId={`fiscal-size-${layoutKey}`}
                  className="hos-liquid-segment__pill hos-liquid-segment__pill--brass"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              ) : active ? (
                <span className="hos-liquid-segment__pill hos-liquid-segment__pill--brass" />
              ) : null}
              <span className="relative z-[1] uppercase tracking-wide">
                {s === "a4" ? "A4" : "80mm"}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (typeof document === "undefined") return null;

  const host = stayModalPortalTarget(isPhone);
  /* In the phone StaySheet: fill the sheet (absolute + h-full), never viewport h-dvh —
   * a viewport-tall child overflows the shorter sheet and its footer/scroll fall off-screen. */
  const inSheet = host !== document.body;
  return createPortal(
    <div
      className={`pointer-events-auto ${inSheet ? "absolute" : "fixed"} inset-0 z-[200] flex items-stretch justify-center bg-[rgba(15,23,42,0.55)] ${
        isPhone ? "p-0" : "p-3 backdrop-blur-sm sm:p-5"
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Fiscal paper"
      data-vaul-no-drag=""
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        className={`flex w-full flex-col overflow-hidden ${
          isPhone
            ? `hos-liquid-shell max-w-none border-0 ${
                inSheet ? "h-full max-h-full rounded-t-[20px]" : "h-dvh max-h-dvh rounded-none"
              }`
            : "hos-surface-glass h-[min(96dvh,920px)] max-h-[96dvh] max-w-[1180px] rounded-xl border border-[color-mix(in_srgb,var(--hos-ink)_10%,transparent)] shadow-[0_40px_100px_-40px_rgba(15,23,42,0.55)]"
        }`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          ref={chromeRef}
          className={`hos-invoice-chrome-hide hos-liquid-metal shrink-0 ${
            isPhone
              ? `rounded-b-[1.35rem] ${inSheet ? "pt-2.5" : "pt-[max(0.65rem,env(safe-area-inset-top))]"}`
              : "border-b border-[color-mix(in_srgb,var(--hos-ink)_8%,transparent)]"
          }`}
          onPointerMove={onLiquidPointer}
        >
          <header
            className={`flex items-start justify-between gap-3 ${
              isPhone ? "px-4 pb-2" : "px-5 py-4"
            }`}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-black tracking-[0.2em] text-[#3a4454]/uppercase">
                Fiscal paper
              </p>
              <h2 className="mt-0.5 truncate text-base font-semibold tracking-tight text-[#10141c] sm:text-lg">
                {activeStay.guestName}
                <span className="text-[#4a5568]"> · Rm {roomLabel}</span>
              </h2>
              <p className="mt-0.5 truncate font-mono text-[11px] text-[#4a5568]">
                {paperNo} · Nu. {totals.balance.toLocaleString("en-BT", { maximumFractionDigits: 0 })}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={`hos-btn-tactile flex shrink-0 items-center justify-center border border-white/45 bg-white/35 text-[#1a2230] shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-md ${
                isPhone
                  ? "size-11 rounded-full"
                  : "min-h-11 rounded-lg px-3 text-sm font-semibold"
              }`}
            >
              {isPhone ? <X className="size-5" strokeWidth={2.25} /> : "Close"}
            </button>
          </header>

          <div className="space-y-2.5 px-4 pb-3.5 lg:hidden">
            <div className="flex items-center gap-2">
              <span className="hos-liquid-chip">
                {BILLING_MODE_LABEL[billingMode]}
              </span>
              <p className="min-w-0 flex-1 truncate text-[11px] font-medium text-[#3a4454]">
                {billingHint}
              </p>
            </div>
            {kindPills("mobile")}
            {sizePills("mobile")}
            {kind === "tax" && !taxIssued ? (
              <Button
                className="hos-btn-ink w-full justify-center"
                disabled={pending || !taxGate?.ok}
                onClick={issueTax}
              >
                Create tax invoice
                <span className="ml-1.5 font-mono text-[10px] opacity-80">
                  {nextFiscalHint}
                </span>
              </Button>
            ) : null}
            {kind === "tax" && taxIssued ? (
              <p className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-center text-[11px] font-semibold text-emerald-900">
                Issued · {activeStay.taxInvoiceNo}
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden lg:grid-cols-[300px_minmax(0,1fr)]">
          <aside className="hos-invoice-chrome-hide hos-scrollbar-slim hidden min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain border-r border-[color-mix(in_srgb,var(--hos-ink)_8%,transparent)] p-4 lg:flex">
            <section>
              <p className="mb-2 text-[10px] font-semibold tracking-[0.16em] text-[var(--hos-ink-3)] uppercase">
                Document
              </p>
              <div className="mb-2 rounded-[12px] border border-[var(--hos-line)] bg-[color-mix(in_srgb,var(--hos-ink)_3%,transparent)] px-2.5 py-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
                  Billing · {BILLING_MODE_LABEL[billingMode]}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[var(--hos-ink-2)]">
                  {billingHint}
                </p>
              </div>
              {kindPills("desk")}
            </section>

            <section>
              <p className="mb-2 text-[10px] font-semibold tracking-[0.16em] text-[var(--hos-ink-3)] uppercase">
                Paper
              </p>
              {sizePills("desk")}
            </section>

            <section className="space-y-2">
              <FieldInput
                label="Email"
                value={emailValue}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setEmail(e.target.value)
                }
                placeholder="guest@example.com"
              />
              <FieldInput
                label="WhatsApp"
                value={whatsappValue}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setWhatsapp(e.target.value)
                }
                placeholder="+975…"
              />
            </section>

            <div className="mt-auto space-y-2 border-t border-[color-mix(in_srgb,var(--hos-ink)_8%,transparent)] pt-4">
              {kind === "tax" && !taxIssued ? (
                <Button
                  className="hos-btn-ink w-full justify-center"
                  disabled={pending || !taxGate?.ok}
                  onClick={issueTax}
                >
                  Create tax invoice
                  <span className="ml-1.5 font-mono text-[10px] opacity-80">
                    {nextFiscalHint}
                  </span>
                </Button>
              ) : null}
              {kind === "tax" && taxIssued ? (
                <p className="rounded-[10px] bg-[rgba(16,185,129,0.12)] px-2.5 py-2 text-center text-[11px] font-semibold text-[var(--hos-emerald)]">
                  Issued · {activeStay.taxInvoiceNo}
                </p>
              ) : null}
              <Button
                className="w-full justify-center"
                disabled={pending || printBlocked}
                title={
                  printBlocked
                    ? "Create the tax invoice before printing fiscal paper"
                    : undefined
                }
                onClick={() =>
                  run("Printed", () => {
                    if (!allocateFolioIfNeeded()) return false;
                    window.print();
                  })
                }
              >
                {printBlocked ? "Print (create INV first)" : "Print"}
              </Button>
              <Button
                variant="secondary"
                className="w-full justify-center"
                disabled={pending || !emailValue.trim() || printBlocked}
                onClick={() =>
                  run("Emailed", () => {
                    if (!allocateFolioIfNeeded()) return false;
                    /* Delivery adapter staged — audit toast only until mailer wired. */
                  })
                }
              >
                Email PDF
              </Button>
              <Button
                variant="ghost"
                className="w-full justify-center"
                disabled={pending || !whatsappValue.trim() || printBlocked}
                onClick={() =>
                  run("WhatsApp queued", () => {
                    if (!allocateFolioIfNeeded()) return false;
                    /* WhatsApp adapter staged — audit toast only until messenger wired. */
                  })
                }
              >
                WhatsApp
              </Button>
            </div>
          </aside>

          <div
            className={`hos-fiscal-stage hos-scrollbar-slim min-h-0 flex-1 overflow-y-auto overscroll-contain ${
              isPhone ? "p-3 pb-28" : "p-4 sm:p-6"
            }`}
            onScroll={onStageScroll}
          >
            {missingProfile && !punaPaper ? (
              <p className="mx-auto mb-3 max-w-[210mm] rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 print:hidden">
                Bill header is missing {missingProfile}. Add them in Settings → Property.
              </p>
            ) : null}
            <HotelStayBillSheet
              letterhead={letterhead}
              title={punaTitle}
              paperNo={paperNo}
              ledgerNo={kind === "tax" && taxIssued ? ledgerSerialLine(paper.taxInvoiceNo) : ledgerSerialLine(paper.folioNo)}
              registrationNo={paper.confirmationNo}
              issueDateIso={punaIssueIso}
              billToName={billTo}
              billToDetail={
                agentBill
                  ? [agentContact ? `Contact:${agentContact}` : null].filter(Boolean).join(" ")
                  : paper.guestPhone
                    ? `Contact:${paper.guestPhone}`
                    : null
              }
              guestDetails={billGuestDetails([paper.guestName])}
              groupName={paper.groupName}
              groupRoomCount={groupRoomCount || undefined}
              checkIn={paper.checkIn}
              checkOut={paper.checkOut}
              sections={billSections}
              net={totals.net}
              sc={totals.sc}
              gst={totals.bst}
              total={totals.charged}
              paid={totals.paid}
              balance={totals.balance}
              scPct={scPct}
              gstPct={gstPct}
              preparedBy={readDeskStaff()?.fullName ?? ""}
              compact={isPhone}
              thermal={size === "thermal"}
              proformaNote={kind === "proforma"}
            />
          </div>
        </div>

        <div
          ref={dockRef}
          className="hos-invoice-chrome-hide hos-liquid-metal hos-liquid-dock shrink-0 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden"
          onPointerMove={onLiquidPointer}
        >
          {sendOpen ? (
            <div className="mb-2 grid gap-2 rounded-2xl border border-white/20 bg-white/10 p-2.5 backdrop-blur-md">
              <FieldInput
                label="Email"
                value={emailValue}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setEmail(e.target.value)
                }
                placeholder="guest@example.com"
              />
              <FieldInput
                label="WhatsApp"
                value={whatsappValue}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setWhatsapp(e.target.value)
                }
                placeholder="+975…"
              />
            </div>
          ) : null}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={pending || printBlocked}
              title={
                printBlocked
                  ? "Create the tax invoice before printing"
                  : undefined
              }
              onClick={() =>
                run("Printed", () => {
                  if (!allocateFolioIfNeeded()) return false;
                  window.print();
                })
              }
              className="hos-btn-tactile hos-liquid-dock-btn hos-liquid-dock-btn--primary disabled:opacity-40"
            >
              <Printer className="size-4" strokeWidth={2.25} />
              Print
            </button>
            <button
              type="button"
              disabled={pending || printBlocked}
              onClick={() => {
                if (!sendOpen) {
                  setSendOpen(true);
                  return;
                }
                if (!emailValue.trim()) {
                  toast.error("Add an email address first");
                  return;
                }
                run("Emailed", () => {
                  if (!allocateFolioIfNeeded()) return false;
                  /* Delivery adapter staged — audit toast only until mailer wired. */
                });
              }}
              className="hos-btn-tactile hos-liquid-dock-btn disabled:opacity-40"
            >
              <Mail className="size-4" strokeWidth={2.25} />
              {sendOpen ? "Send email" : "Email"}
            </button>
            <button
              type="button"
              disabled={pending || printBlocked}
              onClick={() => {
                if (!sendOpen) {
                  setSendOpen(true);
                  return;
                }
                if (!whatsappValue.trim()) {
                  toast.error("Add a WhatsApp number first");
                  return;
                }
                run("WhatsApp queued", () => {
                  if (!allocateFolioIfNeeded()) return false;
                  /* WhatsApp adapter staged — audit toast only until messenger wired. */
                });
              }}
              className="hos-btn-tactile hos-liquid-dock-btn disabled:opacity-40"
            >
              <MessageCircle className="size-4" strokeWidth={2.25} />
              {sendOpen ? "Send WA" : "WhatsApp"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    host,
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <span className="mr-3 inline-block">
      <span className="text-[#5c534c]">{label}</span>
      <span className="px-1">:</span>
      <span className="font-medium">{value}</span>
    </span>
  );
}

function SignLine({ title, name }: { title: string; name: string }) {
  return (
    <div>
      <p className="font-semibold text-[#1a1410]">{title}</p>
      <div className="mt-6 border-b border-[#1a1410]" />
      <p className="mt-1 text-[10px] text-[#5c534c]">{name || "\u00a0"}</p>
    </div>
  );
}

function Row({
  k,
  v,
  bold,
}: {
  k: string;
  v: string;
  bold?: boolean;
}) {
  return (
    <div className={`flex justify-between gap-3 ${bold ? "font-bold" : ""}`}>
      <span>{k}</span>
      <span className="tabular-nums">{v}</span>
    </div>
  );
}
