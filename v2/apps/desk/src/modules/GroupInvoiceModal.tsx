/**
 * Combined agency / master bill for a tour group — same fiscal letterhead
 * design as InvoiceModal (A4 hos-fiscal-sheet).
 */
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { TAX_POLICY_LINE_PREFIX, summarizeAgencyBill } from "@hos-v2/domain";
import { Button, useIsPhone } from "@hos-v2/ui";
import { Lock, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { amountInWordsNu } from "../lib/amount-in-words";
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
  stayBillingMode,
  useFrontOfficeStore,
  type FolioLine,
  type Stay,
} from "../lib/front-office-store";
import { useSettingsStore } from "../lib/settings-store";
import { peekGaplessDocNoExternal } from "../lib/extras-store";
import { displayHotelDocNo } from "../lib/doc-numbers";
import { stayModalPortalTarget } from "../lib/stay-modal-root";

function moneyPlain(n: number) {
  return n.toLocaleString("en-BT", { maximumFractionDigits: 0 });
}

function shortDate(iso: string) {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function lineDesc(line: FolioLine): string {
  if (line.description?.trim()) return line.description.trim();
  if (line.kind === "room") return "Room charge";
  if (line.kind === "fb") return "F&B";
  if (line.kind === "payment") return "Payment";
  if (line.kind === "adjustment") return "Adjustment";
  return line.kind;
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
  const hotelName = useSettingsStore((s) => s.hotelName);
  const dzongkhag = useSettingsStore((s) => s.dzongkhag);
  const tpn = useSettingsStore((s) => s.tpn);
  const tradeLicense = useSettingsStore((s) => s.tradeLicense);
  const hotelAddress = useSettingsStore((s) => s.address);
  const hotelPhone = useSettingsStore((s) => s.phone);
  const hotelEmail = useSettingsStore((s) => s.email);
  const scRate = useSettingsStore((s) => s.scRate);
  const bstRate = useSettingsStore((s) => s.bstRate);
  const scEnabled = useSettingsStore((s) => s.scEnabled);
  const bstEnabled = useSettingsStore((s) => s.bstEnabled);
  const bnbAccountName = useSettingsStore((s) => s.bnbAccountName);
  const bankName = useSettingsStore((s) => s.bankName);
  const bnbAccountNo = useSettingsStore((s) => s.bnbAccountNo);
  const mbobMerchantId = useSettingsStore((s) => s.mbobMerchantId);
  const ensureFolioNo = useFrontOfficeStore((s) => s.ensureFolioNo);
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

  const focPeers = useMemo(
    () => peers.filter((s) => stayBillingMode(s) === "complementary"),
    [peers],
  );

  const chargeLines = useMemo(() => {
    const out: { stay: Stay; line: FolioLine }[] = [];
    for (const s of peers) {
      /* FOC rooms: do not print reversed package noise — shown as Complementary rows. */
      if (stayBillingMode(s) === "complementary") continue;
      for (const l of s.folioLines) {
        if (l.stream !== "master" || l.voided || l.totalAmount < 0) continue;
        if (l.description.startsWith(TAX_POLICY_LINE_PREFIX)) continue;
        out.push({ stay: s, line: l });
      }
    }
    return out;
  }, [peers]);

  const paymentLines = useMemo(() => {
    const out: FolioLine[] = [];
    for (const s of peers) {
      if (stayBillingMode(s) === "complementary") continue;
      for (const l of s.folioLines) {
        if (l.stream !== "master" || l.voided || l.totalAmount >= 0) continue;
        out.push(l);
      }
    }
    return out;
  }, [peers]);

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
  const scLabel = scOn ? `SC ${Math.round(scRate * 100)}%` : "SC exempt";
  const gstLabel = gstOn ? `GST ${Math.round(bstRate * 100)}%` : "GST exempt";
  const bill = useMemo(
    () =>
      summarizeAgencyBill({
        net: totals.net,
        sc: totals.sc,
        gst: totals.bst,
        paid: totals.paid,
        tdsApplies: Boolean(saved?.tdsApplies),
      }),
    [totals, saved?.tdsApplies],
  );
  const billTo = agencyName?.trim() || groupName || "Agency";
  const confs = [...new Set(peers.map((p) => p.confirmationNo))].join(", ");
  const checkIn = peers[0]?.checkIn ?? "";
  const checkOut = peers[0]?.checkOut ?? "";
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const roomsLabel = peers
    .map((p) => p.roomNumber)
    .filter(Boolean)
    .join(", ");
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
  const issueDate = shortDate(new Date().toISOString().slice(0, 10));
  const payableWords = amountInWordsNu(Math.max(0, totals.balance));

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
    >
      <div
        className={`relative flex w-full max-w-[920px] flex-col overflow-hidden rounded-t-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] shadow-[0_24px_64px_-20px_rgba(15,23,42,0.55)] sm:rounded-2xl ${
          inSheet ? "h-full max-h-full" : "max-h-[96dvh]"
        }`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <header className="hos-invoice-chrome-hide no-print flex items-start justify-between gap-3 border-b border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 py-3">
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
          <article
            id="hos-print-root"
            className="hos-fiscal-sheet mx-auto flex w-full max-w-[210mm] flex-col bg-white px-[12mm] py-[8mm] text-[#1a1410] shadow-[0_16px_40px_rgba(26,20,16,0.16)]"
          >
            <header className="flex items-start justify-between gap-3 border-b-2 border-[#1a1410] pb-2">
              <div className="min-w-0">
                <p className="text-[20px] leading-tight font-bold tracking-wide text-[#1a1410]">
                  {hotelName.toUpperCase()}
                </p>
                <p className="mt-0.5 text-[10px] font-bold tracking-[0.16em] text-[#6e2c2c] uppercase">
                  Hotel · {dzongkhag}
                </p>
                <address className="mt-1 text-[11px] leading-snug text-[#3a322c] not-italic">
                  {hotelAddress ? <span className="block">{hotelAddress}</span> : null}
                  {hotelPhone || hotelEmail ? (
                    <span className="block">{[hotelPhone, hotelEmail].filter(Boolean).join(" · ")}</span>
                  ) : null}
                  <span className="block">
                    {[
                      `${dzongkhag}, Bhutan`,
                      tpn ? `TPN ${tpn}` : null,
                      tradeLicense ? `Lic. ${tradeLicense}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </address>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[11px] font-bold tracking-[0.22em] text-[#6e2c2c] uppercase">
                  Agency master bill
                </p>
                <h3 className="mt-0.5 text-[18px] font-semibold tracking-wide text-[#1a1410]">
                  FOLIO {folioLabel}
                </h3>
                <table className="ml-auto mt-1 border-collapse text-[12px]">
                  <tbody>
                    <tr>
                      <td className="pr-3 text-right text-[#5c534c]">Date</td>
                      <td className="text-left font-medium text-[#1a1410]">
                        {issueDate}
                      </td>
                    </tr>
                    <tr>
                      <td className="pr-3 text-right text-[#5c534c]">Currency</td>
                      <td className="text-left font-medium text-[#1a1410]">
                        Nu (BTN)
                      </td>
                    </tr>
                    <tr>
                      <td className="pr-3 text-right text-[#5c534c]">Rooms</td>
                      <td className="text-left font-medium text-[#1a1410]">
                        {peers.length}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </header>

            <p className="mt-1.5 text-[11px] leading-tight">
              <Fact label="Party" value={groupName ?? "Tour party"} />
              <Fact label="Agent" value={billTo} />
              <Fact label="Rooms" value={roomsLabel || String(peers.length)} />
              <Fact
                label="Stay"
                value={`${shortDate(checkIn)} → ${shortDate(checkOut)}${
                  nights ? ` · ${nights}n` : ""
                }`}
              />
              {confs ? <Fact label="Conf" value={confs} /> : null}
            </p>

            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-sm border border-[#d8d0c6] bg-[#f7f4ef] px-2.5 py-2">
                <p className="text-[9.5px] font-bold tracking-[0.16em] text-[#5c534c] uppercase">
                  Bill to
                </p>
                <p className="mt-0.5 text-[13px] font-semibold text-[#1a1410]">
                  {billTo}
                </p>
                <p className="mt-0.5 text-[11px] text-[#3a322c]">
                  Agency folio · room + meals for all party rooms
                </p>
              </div>
              <div className="rounded-sm border border-[#d8d0c6] bg-[#f7f4ef] px-2.5 py-2">
                <p className="text-[9.5px] font-bold tracking-[0.16em] text-[#5c534c] uppercase">
                  From
                </p>
                <p className="mt-0.5 text-[13px] font-semibold text-[#1a1410]">
                  {hotelName}
                </p>
                <p className="mt-0.5 text-[11px] text-[#3a322c]">
                  {[
                    `${peers.length} room${peers.length === 1 ? "" : "s"}`,
                    `${shortDate(checkIn)} → ${shortDate(checkOut)}`,
                    nights ? `${nights} night${nights === 1 ? "" : "s"}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </div>

            <div className="mt-3 flex-1">
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="bg-[#1a1410] text-white">
                    <th className="border border-[#1a1410] px-1.5 py-1.5 text-left font-semibold">
                      Rm
                    </th>
                    <th className="border border-[#1a1410] px-1.5 py-1.5 text-left font-semibold">
                      Guest
                    </th>
                    <th className="border border-[#1a1410] px-1.5 py-1.5 text-left font-semibold">
                      Description
                    </th>
                    <th className="border border-[#1a1410] px-1.5 py-1.5 text-left font-semibold">
                      Arrv
                    </th>
                    <th className="border border-[#1a1410] px-1.5 py-1.5 text-left font-semibold">
                      Dept
                    </th>
                    <th className="border border-[#1a1410] px-1.5 py-1.5 text-right font-semibold">
                      Nights
                    </th>
                    <th className="border border-[#1a1410] px-1.5 py-1.5 text-right font-semibold">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {chargeLines.length === 0 && focPeers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="border border-[#1a1410] px-2 py-6 text-center text-[#5c534c]"
                      >
                        No agency lines yet — check in posts room + meal package
                        to master.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {chargeLines.map(({ stay, line }, i) => {
                        const isRoom = line.kind === "room";
                        const n = nightsBetween(stay.checkIn, stay.checkOut);
                        return (
                          <tr
                            key={`${stay.id}-${line.id}-${i}`}
                            className="align-top"
                          >
                            <td className="border border-[#1a1410] px-1.5 py-1 font-medium">
                              {stay.roomNumber ?? "—"}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1">
                              {stay.guestName}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1">
                              {lineDesc(line)}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 whitespace-nowrap">
                              {isRoom ? shortDate(stay.checkIn) : "—"}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 whitespace-nowrap">
                              {isRoom ? shortDate(stay.checkOut) : "—"}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 text-right tabular-nums">
                              {isRoom ? n || "—" : "—"}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 text-right font-medium tabular-nums">
                              {moneyPlain(line.totalAmount)}
                            </td>
                          </tr>
                        );
                      })}
                      {focPeers.map((stay) => {
                        const n = nightsBetween(stay.checkIn, stay.checkOut);
                        return (
                          <tr key={`foc-${stay.id}`} className="align-top bg-[#f7f4ef]">
                            <td className="border border-[#1a1410] px-1.5 py-1 font-medium">
                              {stay.roomNumber ?? "—"}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1">
                              {stay.guestName}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 font-semibold text-[#6e2c2c]">
                              Complementary (FOC) · house guest · no tax invoice
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 whitespace-nowrap">
                              {shortDate(stay.checkIn)}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 whitespace-nowrap">
                              {shortDate(stay.checkOut)}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 text-right tabular-nums">
                              {n || "—"}
                            </td>
                            <td className="border border-[#1a1410] px-1.5 py-1 text-right font-medium tabular-nums">
                              0
                            </td>
                          </tr>
                        );
                      })}
                    </>
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <td
                      colSpan={5}
                      rowSpan={4}
                      className="border border-[#1a1410] px-2 py-2 align-top text-[10px] leading-snug text-[#3a322c]"
                    >
                      <p className="font-semibold text-[#1a1410]">Tax summary</p>
                      <p className="mt-1">
                        {scLabel} · {gstLabel} on taxable room / F&amp;B nets
                        {saved?.scExempt || saved?.gstExempt
                          ? " per agency tax policy (exemption posted as folio adjustment)"
                          : " per property fiscal settings"}
                        . Guest laundry / minibar remain on each room’s personal folio.
                      </p>
                    </td>
                    <td className="border border-[#1a1410] bg-[#f7f4ef] px-1.5 py-1 text-right font-medium">
                      Subtotal
                    </td>
                    <td className="border border-[#1a1410] px-1.5 py-1 text-right tabular-nums">
                      {moneyPlain(totals.net)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-[#1a1410] bg-[#f7f4ef] px-1.5 py-1 text-right font-medium">
                      {scLabel}
                    </td>
                    <td className="border border-[#1a1410] px-1.5 py-1 text-right tabular-nums">
                      {moneyPlain(totals.sc)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-[#1a1410] bg-[#f7f4ef] px-1.5 py-1 text-right font-medium">
                      {gstLabel}
                    </td>
                    <td className="border border-[#1a1410] px-1.5 py-1 text-right tabular-nums">
                      {moneyPlain(totals.bst)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-[#1a1410] bg-[#1a1410] px-1.5 py-1.5 text-right font-bold text-white">
                      Net payable
                    </td>
                    <td className="border border-[#1a1410] bg-[#1a1410] px-1.5 py-1.5 text-right font-bold text-white tabular-nums">
                      {moneyPlain(totals.charged)}
                    </td>
                  </tr>
                  {totals.paid > 0 ? (
                    <>
                      <tr>
                        <td
                          colSpan={5}
                          className="border border-[#1a1410] px-2 py-1 text-[10px] text-[#5c534c]"
                        >
                          {paymentLines.length
                            ? paymentLines
                                .map(
                                  (p) =>
                                    `${lineDesc(p)} ${moneyPlain(Math.abs(p.totalAmount))}`,
                                )
                                .join(" · ")
                            : "Payments received"}
                        </td>
                        <td className="border border-[#1a1410] bg-[#f7f4ef] px-1.5 py-1 text-right font-medium">
                          Paid
                        </td>
                        <td className="border border-[#1a1410] px-1.5 py-1 text-right tabular-nums text-[#0f6b4c]">
                          −{moneyPlain(totals.paid)}
                        </td>
                      </tr>
                      <tr>
                        <td
                          colSpan={5}
                          className="border border-[#1a1410] px-2 py-1"
                        />
                        <td className="border border-[#1a1410] bg-[#f7f4ef] px-1.5 py-1.5 text-right font-bold">
                          Balance
                        </td>
                        <td className="border border-[#1a1410] px-1.5 py-1.5 text-right font-bold tabular-nums">
                          {moneyPlain(totals.balance)}
                        </td>
                      </tr>
                    </>
                  ) : null}
                  {bill.tds > 0 ? (
                    <>
                      <tr>
                        <td
                          colSpan={5}
                          className="border border-[#1a1410] px-2 py-1 text-[10px] text-[#5c534c]"
                        >
                          TDS 2% on Nu {moneyPlain(bill.tdsBase)} (net + SC, excl. GST) — withheld by agent,
                          certificate to follow
                        </td>
                        <td className="border border-[#1a1410] bg-[#f7f4ef] px-1.5 py-1 text-right font-medium">
                          Less TDS
                        </td>
                        <td className="border border-[#1a1410] px-1.5 py-1 text-right tabular-nums">
                          −{moneyPlain(bill.tds)}
                        </td>
                      </tr>
                      <tr>
                        <td colSpan={5} className="border border-[#1a1410] px-2 py-1" />
                        <td className="border border-[#1a1410] bg-[#f7f4ef] px-1.5 py-1.5 text-right font-bold">
                          Remit
                        </td>
                        <td className="border border-[#1a1410] px-1.5 py-1.5 text-right font-bold tabular-nums">
                          {moneyPlain(bill.expectedRemittance)}
                        </td>
                      </tr>
                    </>
                  ) : null}
                </tfoot>
              </table>
            </div>

            <p className="mt-2 text-[11px] leading-snug">
              <span className="font-semibold">Amount payable (in words)</span>
              <span className="mt-0.5 block uppercase">{payableWords}</span>
            </p>

            <section className="mt-4 grid grid-cols-2 gap-x-8 gap-y-4 text-[11px]">
              <SignLine title="Bill prepared by" name="Front desk" />
              <SignLine title="Authorized signatory" name={hotelName} />
              <SignLine title="Agency acknowledgement" name="" />
              <div>
                <p className="font-semibold">For, {hotelName}</p>
              </div>
            </section>

            {bnbAccountNo || mbobMerchantId ? (
              <section className="mt-4 border border-[#d8d0c6] bg-[#f7f4ef] px-3 py-2.5 text-[11px]">
                <p className="text-[9.5px] font-bold tracking-[0.16em] text-[#5c534c] uppercase">
                  Payment
                </p>
                {bnbAccountNo ? (
                  <p className="mt-1 text-[#3a322c]">
                    {bankName || "Bank"} · {bnbAccountName || hotelName} · A/C {bnbAccountNo}
                  </p>
                ) : null}
                {mbobMerchantId ? (
                  <p className="mt-0.5 text-[#3a322c]">
                    mBoB merchant · {mbobMerchantId}
                  </p>
                ) : null}
              </section>
            ) : null}
          </article>
        </div>
      </div>
    </div>,
    host,
  );
}

export function groupPeersForInvoice(allStays: Stay[], groupId: string): Stay[] {
  return groupMembers(allStays, groupId);
}
