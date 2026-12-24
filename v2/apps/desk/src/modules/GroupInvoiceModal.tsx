/**
 * Combined agency / master bill for a tour group — same fiscal letterhead
 * design as InvoiceModal (A4 hos-fiscal-sheet).
 */
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button, useIsPhone } from "@hos-v2/ui";
import { Lock, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { newIdempotencyKey } from "../lib/api";
import {
  fetchFolioTaxPoliciesRemote,
  isApiUuid,
  syncSetFolioTaxPolicyRemote,
  type FolioTaxPolicyState,
} from "../lib/fo-remote";
import {
  folioBalance,
  folioTotals,
  groupMembers,
  nightsBetween,
  roomTypeNameForStay,
  stayBillingMode,
  useFrontOfficeStore,
  type Stay,
} from "../lib/front-office-store";
import { useSettingsStore } from "../lib/settings-store";
import { peekGaplessDocNoExternal } from "../lib/extras-store";
import { displayHotelDocNo } from "../lib/doc-numbers";
import { stayModalPortalTarget } from "../lib/stay-modal-root";
import { readDeskStaff } from "../lib/desk-session";
import { stayMealPrintRates, useCommercialStore } from "../lib/commercial-store";
import { stayPax } from "../lib/stay-pax";
import { billGuestDetails, buildStayBillSections, mergeMealFoodRows, stripStayRoomIndexSuffix, type BillSection } from "../lib/bill-sections";
import { hotelLetterheadFromStore } from "../lib/hotel-letterhead";
import { stayPaperDocNo } from "../lib/paper-numbers";
import { HotelStayBillSheet } from "./HotelStayBillSheet";

export function GroupInvoiceModal({
  open,
  stays,
  groupName,
  agencyName,
  onClose,
}: {
  open: boolean;
  stays: Stay[];
  groupName: string | null;
  agencyName: string | null;
  onClose: () => void;
}) {
  const isPhone = useIsPhone();
  const agents = useCommercialStore((s) => s.agents);
  const scRate = useSettingsStore((s) => s.scRate);
  const bstRate = useSettingsStore((s) => s.bstRate);
  const scEnabled = useSettingsStore((s) => s.scEnabled);
  const bstEnabled = useSettingsStore((s) => s.bstEnabled);
  const ensureFolioNo = useFrontOfficeStore((s) => s.ensureFolioNo);
  const rooms = useFrontOfficeStore((s) => s.rooms);
  const applyAgencyLineAcks = useFrontOfficeStore((s) => s.applyAgencyLineAcks);

  const peers = useMemo(
    () => stays.filter((s) => !["cancelled", "no_show"].includes(s.status)),
    [stays],
  );

  const agencyFolioIds = useMemo(
    () => [
      ...new Set(
        peers
          .filter((p) => stayBillingMode(p) !== "complementary")
          .map((p) => p.apiAgencyFolioId)
          .filter((id): id is string => isApiUuid(id)),
      ),
    ],
    [peers],
  );
  const folioKey = agencyFolioIds.join(",");

  const [saved, setSaved] = useState<FolioTaxPolicyState | null>(null);
  const [mixed, setMixed] = useState(false);
  const [drift, setDrift] = useState(0);
  const [serverLock, setServerLock] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [draft, setDraft] = useState<FolioTaxPolicyState | null>(null);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [isSaving, startSaving] = useTransition();
  const pendingKey = useRef<string | null>(null);

  const loadPolicies = useCallback(async (ids: string[]) => {
    if (ids.length === 0) {
      setSaved(null);
      setPolicyError(null);
      return;
    }
    const res = await fetchFolioTaxPoliciesRemote(ids);
    if (!res.ok) {
      setPolicyError(res.error);
      return;
    }
    const first = res.data.folios[0]?.policy ?? {
      scExempt: false,
      gstExempt: false,
      tdsApplies: false,
    };
    const isMixed = res.data.folios.some(
      (f) =>
        f.policy.scExempt !== first.scExempt ||
        f.policy.gstExempt !== first.gstExempt ||
        f.policy.tdsApplies !== first.tdsApplies,
    );
    setSaved(first);
    setDraft(first);
    setMixed(isMixed);
    setDrift(res.data.folios.reduce((s, f) => s + Math.abs(f.drift), 0));
    setServerLock(res.data.lockedBy);
    setPolicyError(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    setReasonOpen(false);
    setReason("");
    void loadPolicies(folioKey ? folioKey.split(",") : []);
  }, [open, folioKey, loadPolicies]);

  const issuedInvoiceNos = useMemo(
    () =>
      [
        ...new Set(
          peers
            .map((p) => p.taxInvoiceNo?.trim())
            .filter((n): n is string => Boolean(n)),
        ),
      ].map((n) => displayHotelDocNo(n)),
    [peers],
  );
  const lockedBy = serverLock
    ? displayHotelDocNo(serverLock)
    : (issuedInvoiceNos[0] ?? null);
  const isLocked = lockedBy != null;
  const dirty =
    saved != null &&
    draft != null &&
    (mixed ||
      draft.scExempt !== saved.scExempt ||
      draft.gstExempt !== saved.gstExempt ||
      draft.tdsApplies !== saved.tdsApplies);
  const canEditPolicy = !isLocked && saved != null && !isSaving;

  const submitPolicy = () => {
    if (!draft) return;
    const why = reason.trim();
    if (why.length < 3) {
      toast.error("Give a reason (min 3 characters) for the tax change");
      return;
    }
    if (!pendingKey.current) pendingKey.current = newIdempotencyKey();
    const key = pendingKey.current;
    startSaving(async () => {
      const res = await syncSetFolioTaxPolicyRemote({
        folioIds: agencyFolioIds,
        policy: draft,
        reason: why,
        idempotencyKey: key,
      });
      if (!res.ok) {
        toast.error("Tax policy not saved", { description: res.error });
        return;
      }
      pendingKey.current = null;
      applyAgencyLineAcks(
        res.data.folios.map((f) => ({
          folioId: f.folioId,
          lines: f.line ? [f.line] : [],
          balance: f.balance,
        })),
        `Agency tax policy · SC ${draft.scExempt ? "exempt" : "on"} · GST ${
          draft.gstExempt ? "exempt" : "on"
        } · TDS ${draft.tdsApplies ? "on" : "off"} · ${why}`,
      );
      const posted = res.data.folios.filter((f) => f.line).length;
      toast.success("Tax policy saved", {
        description:
          posted > 0
            ? `${posted} folio${posted === 1 ? "" : "s"} adjusted with append-only tax lines`
            : "No tax amounts changed",
      });
      setReasonOpen(false);
      setReason("");
      await loadPolicies(agencyFolioIds);
    });
  };

  const totals = useMemo(() => {
    let net = 0;
    let sc = 0;
    let bst = 0;
    let charged = 0;
    let paid = 0;
    for (const s of peers) {
      const t = folioTotals(s, "master");
      net += t.net;
      sc += t.sc;
      bst += t.bst;
      charged += t.charged;
      paid += t.paid;
    }
    const balance = peers.reduce((n, s) => n + folioBalance(s, "master"), 0);
    return { net, sc, bst, charged, paid, balance };
  }, [peers]);

  const scOn = scEnabled && !(saved?.scExempt ?? false);
  const gstOn = bstEnabled && !(saved?.gstExempt ?? false);
  const billTo = agencyName?.trim() || groupName || "Agency";
  const confs = [...new Set(peers.map((p) => p.confirmationNo))].join(", ");
  const checkIn = peers[0]?.checkIn ?? "";
  const checkOut = peers[0]?.checkOut ?? "";
  const committedFns = peers
    .map((p) => p.folioNo)
    .filter((n): n is string => Boolean(n?.trim()))
    .map((n) => displayHotelDocNo(n));
  const folioNo = displayHotelDocNo(committedFns[0] ?? peekGaplessDocNoExternal("FN"));
  const invHint = displayHotelDocNo(peekGaplessDocNoExternal("INV"));
  const folioLabel =
    committedFns.length > 1
      ? `${committedFns[0]} (+${committedFns.length - 1})`
      : committedFns.length === 1
        ? committedFns[0]!
        : `${folioNo} · draft`;
  const issueDateIso = new Date().toISOString().slice(0, 10);
  const agentContact =
    agents.find(
      (agent) =>
        agent.name.trim().toLowerCase() === billTo.trim().toLowerCase(),
    )?.contact ?? "";
  const punaTaxIssued = peers.some((stay) => Boolean(stay.taxInvoiceNo?.trim()));
  const letterhead = hotelLetterheadFromStore();
  const paperNo = stayPaperDocNo({
    storedDocNo: committedFns[0] ?? folioNo,
    issueDateIso,
  });
  const billSections = useMemo(() => {
    const merged: BillSection[] = [];
    for (const stay of peers) {
      if (stayBillingMode(stay) === "complementary") continue;
      const stayLines = stay.folioLines.filter(
        (l) => l.stream === "master" && !l.voided && l.kind !== "payment",
      );
      const built = buildStayBillSections({
        stay: {
          guestName: stripStayRoomIndexSuffix(stay.guestName) || stay.guestName,
          checkIn: stay.checkIn,
          checkOut: stay.checkOut,
          nationality: stay.nationality || "—",
          nights: nightsBetween(stay.checkIn, stay.checkOut),
          roomNumber: stay.roomNumber,
          roomCategory: roomTypeNameForStay(rooms, stay),
          adults: stay.adults,
          pax: stayPax(stay),
          mealRates: stayMealPrintRates(stay),
        },
        lines: stayLines,
      });
      for (const section of built) {
        const existing = merged.find((m) => m.id === section.id);
        if (!existing) {
          merged.push(section);
          continue;
        }
        if (existing.id === "room" && section.id === "room") {
          existing.roomRows.push(...section.roomRows);
        } else if (existing.id !== "room" && section.id !== "room") {
          existing.items = mergeMealFoodRows([...existing.items, ...section.items]);
        }
      }
    }
    return merged;
  }, [peers, rooms]);
  const guestDetails = billGuestDetails(peers.map((stay) => stay.guestName));

  if (!open) return null;
  if (typeof document === "undefined") return null;

  const host = stayModalPortalTarget(isPhone);
  const inSheet = host !== document.body;
  return createPortal(
    <div
      className={`pointer-events-auto ${inSheet ? "absolute" : "fixed"} inset-0 z-[200] flex items-end justify-center bg-[rgba(15,23,42,0.55)] p-0 sm:items-center sm:p-4`}
      role="dialog"
      aria-modal="true"
      aria-label="Group agency bill"
      data-vaul-no-drag=""
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        className={`relative flex min-h-0 w-full max-w-[920px] flex-col overflow-hidden rounded-t-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] shadow-[0_24px_64px_-20px_rgba(15,23,42,0.55)] sm:rounded-2xl ${
          inSheet ? "h-full max-h-full" : "h-[min(96dvh,920px)] max-h-[96dvh]"
        }`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <header className="hos-invoice-chrome-hide no-print flex shrink-0 items-start justify-between gap-3 border-b border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 py-3">
          <div className="min-w-0">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--hos-brass-ink)]">
              Group master bill · fiscal paper
            </p>
            <h2 className="m-0 truncate text-[17px] font-semibold tracking-tight text-[var(--hos-ink)]">
              {billTo}
            </h2>
            <p className="m-0 mt-0.5 text-[11px] text-[var(--hos-ink-3)]">
              {groupName ?? "Tour party"} · {peers.length} rooms · Folio{" "}
              {folioLabel} · next tax {invHint}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              {isLocked ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--hos-emerald)_16%,transparent)] px-2 py-0.5 font-semibold text-[var(--hos-emerald)]">
                  <Lock className="size-3" />
                  Tax locked · {lockedBy}
                </span>
              ) : null}
              {agencyFolioIds.length === 0 ? (
                <span className="text-[var(--hos-ink-3)]">
                  No synced agency folio yet — tax policy available after check-in posts to master.
                </span>
              ) : saved == null ? (
                <span className="text-[var(--hos-ink-3)]">
                  {policyError ? `Tax policy unavailable · ${policyError}` : "Loading tax policy…"}
                </span>
              ) : (
                <>
                  {(
                    [
                      ["scExempt", scEnabled ? `SC ${Math.round(scRate * 100)}%` : "SC off", true],
                      ["gstExempt", bstEnabled ? `GST ${Math.round(bstRate * 100)}%` : "GST off", true],
                      ["tdsApplies", "2% TDS", false],
                    ] as const
                  ).map(([key, label, inverted]) => {
                    const value = draft?.[key] ?? false;
                    const on = inverted ? !value : value;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={on}
                        disabled={!canEditPolicy}
                        onClick={() =>
                          setDraft((d) => (d ? { ...d, [key]: !d[key] } : d))
                        }
                        className={`rounded-full border px-2 py-0.5 font-medium ${
                          on
                            ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                            : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                        } ${canEditPolicy ? "" : "cursor-not-allowed opacity-60"}`}
                      >
                        {label}: {on ? "ON" : key === "tdsApplies" ? "OFF" : "EXEMPT"}
                      </button>
                    );
                  })}
                  {mixed ? (
                    <span className="text-[var(--hos-ruby)]">Rooms differ — apply to align</span>
                  ) : null}
                  {!dirty && drift > 0 && !isLocked ? (
                    <button
                      type="button"
                      disabled={!canEditPolicy}
                      onClick={() => setReasonOpen(true)}
                      className="rounded-full border border-[var(--hos-ruby)] px-2 py-0.5 font-medium text-[var(--hos-ruby)]"
                    >
                      New charges since policy · re-apply
                    </button>
                  ) : null}
                  {dirty ? (
                    <button
                      type="button"
                      disabled={!canEditPolicy}
                      onClick={() => setReasonOpen(true)}
                      className="rounded-full border border-[var(--hos-brass)] bg-[var(--hos-brass)] px-2.5 py-0.5 font-semibold text-white"
                    >
                      Apply tax change…
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              className="!h-9 !rounded-xl"
              onClick={() => {
                for (const p of peers) {
                  const res = ensureFolioNo(p.id);
                  if (!res.ok) {
                    toast.error(res.error);
                    return;
                  }
                }
                window.setTimeout(() => window.print(), 50);
                toast.success("Group bill print · FN allocated");
              }}
            >
              <Printer className="size-3.5" />
              Print
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="!h-9 !min-w-9 !rounded-xl !px-2"
              aria-label="Close"
              onClick={onClose}
            >
              <X className="size-4" />
            </Button>
          </div>
        </header>

        {reasonOpen && draft ? (
          <div className="no-print absolute inset-x-0 top-0 z-10 border-b border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 py-3 shadow-[var(--hos-elevated-shadow)]">
            <p className="m-0 text-[13px] font-semibold text-[var(--hos-ink)]">
              Apply to {agencyFolioIds.length} agency folio
              {agencyFolioIds.length === 1 ? "" : "s"}: SC {draft.scExempt ? "exempt" : "on"} · GST{" "}
              {draft.gstExempt ? "exempt" : "on"} · TDS {draft.tdsApplies ? "on" : "off"}
            </p>
            <p className="m-0 mt-0.5 text-[11px] text-[var(--hos-ink-3)]">
              Posts append-only tax lines on each folio. Blocked once a tax invoice is issued.
            </p>
            <label className="mt-2 block text-[11px] font-medium text-[var(--hos-ink-2)]">
              Reason (audit log)
              <input
                autoFocus
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitPolicy();
                  if (e.key === "Escape") setReasonOpen(false);
                }}
                maxLength={300}
                className="hos-input mt-1 !min-h-10 w-full"
                placeholder="e.g. USD tour package · GST zero-rated per agency contract"
              />
            </label>
            <div className="mt-2 flex justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={isSaving}
                onClick={() => setReasonOpen(false)}
              >
                Cancel
              </Button>
              <Button size="sm" disabled={isSaving} onClick={submitPolicy}>
                {isSaving ? "Saving…" : "Apply"}
              </Button>
            </div>
          </div>
        ) : null}

        <div className="hos-fiscal-stage hos-scrollbar-slim min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#ebe6df] p-4 sm:p-6">
          <HotelStayBillSheet
            letterhead={letterhead}
            title={punaTaxIssued ? "TAX INVOICE" : "FOLIO"}
            paperNo={paperNo}
            ledgerNo={folioLabel}
            registrationNo={confs || "—"}
            issueDateIso={issueDateIso}
            billToName={billTo}
            billToDetail={agentContact ? `Contact:${agentContact}` : null}
            guestDetails={guestDetails || groupName || "—"}
            groupName={groupName}
            groupRoomCount={peers.length}
            checkIn={checkIn}
            checkOut={checkOut}
            sections={billSections}
            net={totals.net}
            sc={totals.sc}
            gst={totals.bst}
            total={totals.charged}
            paid={totals.paid}
            balance={totals.balance}
            scPct={Math.round((scOn ? scRate : 0) * 100)}
            gstPct={Math.round((gstOn ? bstRate : 0) * 100)}
            preparedBy={readDeskStaff()?.fullName ?? ""}
            compact={isPhone}
            emptyHint="No agency lines yet — check in posts room + meal package to master."
          />
        </div>
      </div>
    </div>,
    host,
  );
}

export function groupPeersForInvoice(allStays: Stay[], groupId: string): Stay[] {
  return groupMembers(allStays, groupId);
}
