import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import { barIssueNeedsManagerPin } from "@hos-v2/domain";
import { newIdempotencyKey } from "../../lib/api";
import {
  BAR_ISSUE_REASONS,
  ISSUE_REASON_LABEL,
  logBarIssue,
  type BarIssueReason,
  type BarStaff,
  type CountItem,
} from "../../lib/bar-stock-api";
import { PinField, Stepper } from "./bar-ui";

const QUICK: BarIssueReason[] = ["staff_drink", "spillage", "comp_guest", "breakage"];

/**
 * Every bottle that leaves the shelf without a bill goes through here, so the count
 * can tell "logged" loss from "missing" loss. Server locks the SKU and fails closed.
 */
export function BarIssuePanel({
  items,
  staff,
  initialSkuId,
  onDone,
  onClose,
}: {
  items: CountItem[];
  staff: BarStaff[];
  initialSkuId?: string | null;
  onDone: () => void;
  onClose?: () => void;
}) {
  const [pending, start] = useTransition();
  const [skuId, setSkuId] = useState(initialSkuId ?? "");
  const [find, setFind] = useState("");
  const [reason, setReason] = useState<BarIssueReason>("staff_drink");
  const [unit, setUnit] = useState<"peg" | "bottle">("peg");
  const [qty, setQty] = useState(1);
  const [forStaffId, setForStaffId] = useState("");
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState(() => newIdempotencyKey());

  const sku = items.find((i) => i.skuId === skuId) ?? null;
  const pegsAllowed = sku?.bottleMl != null;
  const effectiveUnit: "peg" | "bottle" = pegsAllowed ? unit : "bottle";
  const needsPin = barIssueNeedsManagerPin(reason);
  const needsNote = reason === "breakage" || reason === "transfer_out";
  const matches = useMemo(() => {
    const needle = find.trim().toLowerCase();
    if (!needle) return items.slice(0, 40);
    return items.filter((i) => i.name.toLowerCase().includes(needle) || i.code.toLowerCase().includes(needle)).slice(0, 40);
  }, [find, items]);

  const blocker = !sku
    ? "Pick a bottle"
    : qty <= 0
      ? "Quantity must be at least 1"
      : reason === "staff_drink" && !forStaffId
        ? "Pick who had the drink"
        : needsPin && pin.length < 4
          ? "Manager PIN needed"
          : needsNote && !note.trim()
            ? "Add a short note"
            : null;

  const submit = () => {
    if (blocker || !sku || pending) return;
    setError(null);
    start(async () => {
      const res = await logBarIssue({
        skuId: sku.skuId,
        unit: effectiveUnit,
        qty,
        reason,
        ...(reason === "staff_drink" ? { forStaffId } : {}),
        note,
        ...(needsPin ? { managerPin: pin } : {}),
        idempotencyKey: key,
      });
      if (!res.ok) {
        setError(res.error);
        if (res.code === "PIN") setPin("");
        return;
      }
      toast.success(
        `${ISSUE_REASON_LABEL[reason]} logged · ${qty} ${effectiveUnit === "peg" ? "peg" : "btl"} ${sku.name}`,
      );
      setKey(newIdempotencyKey());
      setQty(1);
      setPin("");
      setNote("");
      onDone();
    });
  };

  return (
    <div className="flex flex-col gap-3" data-testid="bar-issue-panel">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-[15px] font-bold text-[var(--hos-ink)]">Log bottle out (no bill)</h2>
        {onClose ? (
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Reason">
        {[...QUICK, ...BAR_ISSUE_REASONS.filter((r) => !QUICK.includes(r))].map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={reason === r}
            onClick={() => setReason(r)}
            className={[
              "h-9 rounded-full border px-3 text-[12.5px] font-semibold",
              reason === r
                ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]",
            ].join(" ")}
            data-testid={`bar-issue-reason-${r}`}
          >
            {ISSUE_REASON_LABEL[r]}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-1.5">
        <input
          type="search"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setFind("");
              e.currentTarget.blur();
            }
          }}
          placeholder="Find bottle…"
          className="h-10 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 text-sm outline-none focus:border-[var(--hos-primary)]"
          data-testid="bar-issue-find"
        />
        <div className="flex max-h-40 flex-wrap gap-1.5 overflow-auto">
          {matches.length === 0 ? (
            <span className="text-[12px] text-[var(--hos-ink-3)]">No bar bottles match. Turn on tracking on the board.</span>
          ) : (
            matches.map((i) => (
              <button
                key={i.skuId}
                type="button"
                onClick={() => setSkuId(i.skuId)}
                className={[
                  "rounded-lg border px-2.5 py-1.5 text-left text-[12.5px] font-semibold",
                  skuId === i.skuId
                    ? "border-[var(--hos-brass)] bg-[var(--hos-tile-1,#f7e5b2)] text-[var(--hos-ink)]"
                    : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]",
                ].join(" ")}
                data-testid={`bar-issue-sku-${i.code}`}
              >
                {i.name}
                {i.bottleMl ? <span className="ml-1 text-[10.5px] text-[var(--hos-ink-3)]">{i.bottleMl} ml</span> : null}
              </button>
            ))
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {pegsAllowed ? (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--hos-ink-3)]">Unit</span>
            <div className="flex gap-1">
              {(["peg", "bottle"] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUnit(u)}
                  className={[
                    "h-11 rounded-xl border px-3 text-[13px] font-semibold",
                    effectiveUnit === u
                      ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                      : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]",
                  ].join(" ")}
                >
                  {u === "peg" ? `Peg (${sku?.pourMl ?? 30} ml)` : "Full bottle"}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <Stepper label={effectiveUnit === "peg" ? "Pegs" : "Bottles"} value={qty} onChange={setQty} testId="bar-issue-qty" />
      </div>

      {reason === "staff_drink" ? (
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
          Who had it
          <select
            value={forStaffId}
            onChange={(e) => setForStaffId(e.target.value)}
            className="h-11 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 text-sm"
            data-testid="bar-issue-for-staff"
          >
            <option value="">Select staff…</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.role}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
        Note{needsNote ? " (required)" : ""}
        <input
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 300))}
          className="h-10 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 text-sm outline-none focus:border-[var(--hos-primary)]"
          data-testid="bar-issue-note"
        />
      </label>

      {needsPin ? (
        <div className="rounded-xl border border-[var(--hos-brass)] bg-[var(--hos-tile-1,#f7e5b2)] p-3">
          <p className="m-0 mb-2 text-[12px] font-semibold text-[var(--hos-ink)]">
            {ISSUE_REASON_LABEL[reason]} needs a manager PIN. The manager's name goes on the record.
          </p>
          <PinField label="Manager PIN" value={pin} onChange={setPin} testId="bar-issue-manager-pin" />
        </div>
      ) : null}

      {error ? (
        <p className="m-0 rounded-lg bg-[var(--hos-tile-4,#f3dccf)] px-3 py-2 text-[12.5px] font-semibold text-[var(--hos-ruby)]" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button onClick={submit} disabled={Boolean(blocker) || pending} data-testid="bar-issue-submit">
          {pending ? "Logging…" : "Log it"}
        </Button>
        {blocker ? <span className="text-[12px] text-[var(--hos-ink-3)]">{blocker}</span> : null}
      </div>
    </div>
  );
}
