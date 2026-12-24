import { CheckCircle2, ClipboardCheck, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge, Button, EmptyState } from "@hos-v2/ui";
import { formatNu } from "../../lib/front-office-store";
import {
  acceptBarCount,
  BAR_GROUP_LABEL,
  baseToHuman,
  fetchCountCurrent,
  saveCountLines,
  startBarCount,
  submitBarCount,
  type BarCount,
  type BarStaff,
  type CountItem,
} from "../../lib/bar-stock-api";
import { PinField, shortTime, Stepper, TenthsBottle } from "./bar-ui";

type Draft = { sealedCartons: number; fullBottles: number; openTenths: number[]; touched: boolean };

const EMPTY: Draft = { sealedCartons: 0, fullBottles: 0, openTenths: [], touched: false };

function draftsFrom(count: BarCount | null): Record<string, Draft> {
  const out: Record<string, Draft> = {};
  for (const l of count?.lines ?? []) {
    out[l.skuId] = {
      sealedCartons: l.sealedCartons,
      fullBottles: l.fullBottles,
      openTenths: [...l.openTenths],
      touched: true,
    };
  }
  return out;
}

/**
 * Blind shift handover count. Expected never reaches this screen while drafting;
 * both bartenders sign with their own PIN, then a manager reviews and accepts.
 */
export function BarCountPanel({ canManage, onChanged }: { canManage: boolean; onChanged: () => void }) {
  const [pending, start] = useTransition();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [count, setCount] = useState<BarCount | null>(null);
  const [items, setItems] = useState<CountItem[]>([]);
  const [staff, setStaff] = useState<BarStaff[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const dirty = useRef<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<"shift" | "opening">("shift");
  const [outgoingId, setOutgoingId] = useState("");
  const [incomingId, setIncomingId] = useState("");
  const [outPin, setOutPin] = useState("");
  const [inPin, setInPin] = useState("");

  const load = useCallback(async (countId?: string) => {
    setLoading(true);
    const res = await fetchCountCurrent(countId);
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.error);
      return;
    }
    setLoadError(null);
    setCount(res.data.count);
    setItems(res.data.items);
    setStaff(res.data.staff);
    setDrafts(draftsFrom(res.data.count));
    dirty.current.clear();
    if (res.data.count?.outgoingStaffId) setOutgoingId(res.data.count.outgoingStaffId);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const ordered = useMemo(
    () => [...items].sort((a, b) => a.shelfOrder - b.shelfOrder || a.name.localeCompare(b.name)),
    [items],
  );
  const doneCount = ordered.filter((i) => drafts[i.skuId]?.touched).length;
  const allCounted = ordered.length > 0 && doneCount === ordered.length;

  const flush = useCallback(async (): Promise<boolean> => {
    if (!count || count.status !== "draft") return true;
    const ids = [...dirty.current];
    if (ids.length === 0) return true;
    setSaving(true);
    const lines = ids.map((skuId) => {
      const d = drafts[skuId] ?? EMPTY;
      return { skuId, sealedCartons: d.sealedCartons, fullBottles: d.fullBottles, openTenths: d.openTenths };
    });
    const res = await saveCountLines(count.id, lines);
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      toast.error(`Count not saved: ${res.error}`);
      return false;
    }
    for (const id of ids) dirty.current.delete(id);
    setError(null);
    return true;
  }, [count, drafts]);

  useEffect(() => {
    if (!count || count.status !== "draft" || dirty.current.size === 0) return;
    const t = window.setTimeout(() => {
      void flush();
    }, 2500);
    return () => window.clearTimeout(t);
  }, [drafts, count, flush]);

  const edit = (skuId: string, patch: Partial<Draft>) => {
    dirty.current.add(skuId);
    setDrafts((prev) => ({ ...prev, [skuId]: { ...(prev[skuId] ?? EMPTY), ...patch, touched: true } }));
  };

  const begin = () =>
    start(async () => {
      const res = await startBarCount({ kind, ...(outgoingId ? { outgoingStaffId: outgoingId } : {}) });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setError(null);
      await load(res.data.count?.id);
      onChanged();
    });

  const sign = () =>
    start(async () => {
      if (!count) return;
      if (!(await flush())) return;
      const res = await submitBarCount({
        countId: count.id,
        outgoingStaffId: outgoingId,
        outgoingPin: outPin,
        incomingStaffId: incomingId,
        incomingPin: inPin,
      });
      setOutPin("");
      setInPin("");
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setError(null);
      toast.success("Count signed by both bartenders");
      await load(count.id);
      onChanged();
    });

  const accept = () =>
    start(async () => {
      if (!count) return;
      const res = await acceptBarCount(count.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setError(null);
      toast.success(
        res.data.alerts > 0
          ? `Accepted · ${res.data.alerts} bottle${res.data.alerts === 1 ? "" : "s"} short — owner alerted`
          : "Accepted · ledger journalled to the count",
      );
      await load(count.id);
      onChanged();
    });

  if (loading && !count) {
    return <div className="h-40 animate-pulse rounded-2xl bg-[var(--hos-canvas-2)]" aria-busy />;
  }
  if (loadError) {
    return (
      <EmptyState
        title="Could not load the bar count"
        description={loadError}
        action={
          <Button variant="secondary" onClick={() => void load()}>
            Retry
          </Button>
        }
      />
    );
  }

  /* ── No open count: start one ─────────────────────────────────────────── */
  if (!count || count.status === "accepted") {
    return (
      <div className="flex flex-col gap-4" data-testid="bar-count-start">
        {count?.status === "accepted" ? (
          <CountReview count={count} items={items} canManage={canManage} pending={pending} onAccept={accept} />
        ) : null}
        <div className="rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4">
          <h2 className="m-0 text-[15px] font-bold text-[var(--hos-ink)]">Start a bar count</h2>
          <p className="m-0 mt-1 text-[12.5px] text-[var(--hos-ink-3)]">
            Count every bottle on the shelf. The system's figure stays hidden until both bartenders sign.
          </p>
          {items.length === 0 ? (
            <p className="m-0 mt-3 text-[12.5px] font-semibold text-[var(--hos-ruby)]">
              No bottles are on the bar board yet. A manager turns on tracking from the Board tab.
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-end gap-3">
            {canManage ? (
              <div className="flex gap-1">
                {(["shift", "opening"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(k)}
                    className={[
                      "h-10 rounded-xl border px-3 text-[13px] font-semibold",
                      kind === k
                        ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                        : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]",
                    ].join(" ")}
                  >
                    {k === "shift" ? "Shift handover" : "Opening count"}
                  </button>
                ))}
              </div>
            ) : null}
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
              Outgoing bartender
              <select
                value={outgoingId}
                onChange={(e) => setOutgoingId(e.target.value)}
                className="h-10 min-w-[200px] rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 text-sm"
              >
                <option value="">Me (logged in)</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <Button onClick={begin} disabled={pending || items.length === 0} data-testid="bar-count-begin">
              <ClipboardCheck className="size-4" aria-hidden />
              {pending ? "Starting…" : "Start count"}
            </Button>
          </div>
          {kind === "opening" ? (
            <p className="m-0 mt-2 text-[12px] text-[var(--hos-ink-3)]">
              Opening count resets the shelf baseline. Gaps are journalled as opening_count — sales stay untouched.
            </p>
          ) : null}
          {error ? <ErrorLine text={error} /> : null}
        </div>
      </div>
    );
  }

  /* ── Submitted: manager reveal + accept ───────────────────────────────── */
  if (count.status === "submitted") {
    return (
      <div className="flex flex-col gap-3">
        <CountReview count={count} items={items} canManage={canManage} pending={pending} onAccept={accept} />
        {error ? <ErrorLine text={error} /> : null}
      </div>
    );
  }

  /* ── Draft: blind count cards ─────────────────────────────────────────── */
  const pct = ordered.length ? Math.round((doneCount / ordered.length) * 100) : 0;
  return (
    <div className="flex flex-col gap-3" data-testid="bar-count-draft">
      <div className="sticky top-0 z-10 flex flex-col gap-1.5 rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-[14px] text-[var(--hos-ink)]">
            {count.kind === "opening" ? "Opening count" : "Shift count"} · started {shortTime(count.startedAt)}
          </strong>
          <span className="hos-num text-[13px] font-semibold text-[var(--hos-ink-2)]" data-testid="bar-count-progress">
            {doneCount}/{ordered.length} counted{saving ? " · saving…" : dirty.current.size > 0 ? " · unsaved" : " · saved"}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-[var(--hos-canvas-2)]" aria-hidden>
          <div className="h-full rounded-full bg-[var(--hos-emerald)] transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {ordered.map((item) => {
          const d = drafts[item.skuId] ?? EMPTY;
          return (
            <section
              key={item.skuId}
              className={[
                "flex flex-col gap-3 rounded-2xl border bg-[var(--hos-cell)] p-4",
                d.touched ? "border-[var(--hos-emerald)]" : "border-[var(--hos-line)]",
              ].join(" ")}
              data-testid={`bar-count-card-${item.code}`}
            >
              <header className="flex items-start justify-between gap-2">
                <div>
                  <strong className="text-[15px] text-[var(--hos-ink)]">{item.name}</strong>
                  <div className="text-[11.5px] text-[var(--hos-ink-3)]">
                    {item.barGroup ? `${BAR_GROUP_LABEL[item.barGroup]} · ` : ""}
                    {item.bottleMl ? `${item.bottleMl} ml` : "per bottle"}
                    {item.caseSize ? ` · ${item.caseSize}/carton` : ""}
                  </div>
                </div>
                {d.touched ? (
                  <CheckCircle2 className="size-5 text-[var(--hos-emerald)]" aria-label="Counted" />
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => edit(item.skuId, {})}
                    data-testid={`bar-count-none-${item.code}`}
                  >
                    None on shelf
                  </Button>
                )}
              </header>
              <div className="flex flex-wrap gap-4">
                {item.caseSize ? (
                  <Stepper
                    label="Sealed cartons"
                    value={d.sealedCartons}
                    onChange={(v) => edit(item.skuId, { sealedCartons: v })}
                    testId={`bar-count-cartons-${item.code}`}
                  />
                ) : null}
                <Stepper
                  label="Full bottles"
                  value={d.fullBottles}
                  onChange={(v) => edit(item.skuId, { fullBottles: v })}
                  testId={`bar-count-bottles-${item.code}`}
                />
              </div>
              {item.bottleMl ? (
                <div className="flex flex-col gap-1.5">
                  {d.openTenths.map((t, idx) => (
                    <TenthsBottle
                      key={idx}
                      label={`Open bottle ${idx + 1}`}
                      value={t}
                      onChange={(v) =>
                        edit(item.skuId, { openTenths: d.openTenths.map((x, j) => (j === idx ? v : x)) })
                      }
                      onRemove={() => edit(item.skuId, { openTenths: d.openTenths.filter((_, j) => j !== idx) })}
                      testId={`bar-count-open-${item.code}-${idx}`}
                    />
                  ))}
                  {d.openTenths.length < 12 ? (
                    <button
                      type="button"
                      onClick={() => edit(item.skuId, { openTenths: [...d.openTenths, 5] })}
                      className="inline-flex h-10 items-center gap-1.5 self-start rounded-xl border border-dashed border-[var(--hos-line-2)] px-3 text-[12.5px] font-semibold text-[var(--hos-ink-2)]"
                      data-testid={`bar-count-add-open-${item.code}`}
                    >
                      <Plus className="size-4" aria-hidden /> Open bottle
                    </button>
                  ) : null}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>

      <div className="rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4" data-testid="bar-count-sign">
        <h3 className="m-0 text-[14px] font-bold text-[var(--hos-ink)]">Sign the handover</h3>
        {!allCounted ? (
          <p className="m-0 mt-1 text-[12.5px] text-[var(--hos-ink-3)]">
            Count all {ordered.length} bottles first ({ordered.length - doneCount} left). Tap “None on shelf” for empty ones.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
                Outgoing bartender
                <select
                  value={outgoingId}
                  onChange={(e) => setOutgoingId(e.target.value)}
                  className="h-11 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 text-sm"
                  data-testid="bar-count-out-staff"
                >
                  <option value="">Select…</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <PinField label="Outgoing PIN" value={outPin} onChange={setOutPin} testId="bar-count-out-pin" />
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
                Incoming bartender
                <select
                  value={incomingId}
                  onChange={(e) => setIncomingId(e.target.value)}
                  className="h-11 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 text-sm"
                  data-testid="bar-count-in-staff"
                >
                  <option value="">Select…</option>
                  {staff
                    .filter((s) => s.id !== outgoingId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
              <PinField label="Incoming PIN" value={inPin} onChange={setInPin} testId="bar-count-in-pin" />
            </div>
          </div>
        )}
        {error ? <ErrorLine text={error} /> : null}
        <div className="mt-3 flex items-center gap-3">
          <Button
            onClick={sign}
            disabled={
              pending ||
              !allCounted ||
              !outgoingId ||
              !incomingId ||
              outgoingId === incomingId ||
              outPin.length < 4 ||
              inPin.length < 4
            }
            data-testid="bar-count-submit"
          >
            {pending ? "Signing…" : "Sign & submit"}
          </Button>
          <Button variant="secondary" onClick={() => void flush()} disabled={saving || dirty.current.size === 0}>
            Save now
          </Button>
        </div>
      </div>
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return (
    <p
      className="m-0 mt-2 rounded-lg bg-[var(--hos-tile-4,#f3dccf)] px-3 py-2 text-[12.5px] font-semibold text-[var(--hos-ruby)]"
      role="alert"
    >
      {text}
    </p>
  );
}

function CountReview({
  count,
  items,
  canManage,
  pending,
  onAccept,
}: {
  count: BarCount;
  items: CountItem[];
  canManage: boolean;
  pending: boolean;
  onAccept: () => void;
}) {
  const byId = new Map(items.map((i) => [i.skuId, i]));
  const rows = count.lines
    .map((l) => ({ l, item: byId.get(l.skuId) }))
    .filter((r): r is { l: (typeof count.lines)[number]; item: CountItem } => Boolean(r.item))
    .sort((a, b) => (a.l.varianceNu ?? 0) - (b.l.varianceNu ?? 0));
  const human = (base: number, item: CountItem) =>
    baseToHuman(base, { unit: item.bottleMl ? "ml" : "bottle", pourMl: item.pourMl });

  return (
    <div className="rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4" data-testid="bar-count-review">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="m-0 text-[15px] font-bold text-[var(--hos-ink)]">
            {count.status === "accepted" ? "Last accepted count" : "Signed count — waiting for manager"}
          </h2>
          <p className="m-0 mt-0.5 text-[12px] text-[var(--hos-ink-3)]">
            Out: {count.outgoingName ?? "—"} · In: {count.incomingName ?? "—"}
            {count.submittedAt ? ` · signed ${shortTime(count.submittedAt)}` : ""}
          </p>
        </div>
        {count.varianceNu != null ? (
          <Badge tone={count.varianceNu < 0 ? "danger" : "success"} data-testid="bar-count-variance-total">
            {count.varianceNu < 0 ? "Short " : "Over "}
            {formatNu(Math.abs(count.varianceNu))}
          </Badge>
        ) : null}
      </div>
      {!count.revealed ? (
        <p className="m-0 mt-3 text-[12.5px] text-[var(--hos-ink-2)]">
          The count is locked. A manager will open it, compare with the system and accept.
        </p>
      ) : (
        <div className="mt-3 overflow-auto">
          <table className="w-full min-w-[620px] text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--hos-line)] text-[10.5px] uppercase text-[var(--hos-ink-3)]">
                <th className="px-2 py-2">Bottle</th>
                <th className="px-2 py-2 text-right">Opening</th>
                <th className="px-2 py-2 text-right">+ In</th>
                <th className="px-2 py-2 text-right">− Sold</th>
                <th className="px-2 py-2 text-right">− Issued</th>
                <th className="px-2 py-2 text-right">Expected</th>
                <th className="px-2 py-2 text-right">Counted</th>
                <th className="px-2 py-2 text-right">Variance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hos-line)] bg-[var(--hos-cell)]">
              {rows.map(({ l, item }) => {
                const v = l.varianceBase ?? 0;
                return (
                  <tr key={l.skuId} data-testid={`bar-review-row-${item.code}`}>
                    <td className="px-2 py-2 font-semibold text-[var(--hos-ink)]">{item.name}</td>
                    <td className="hos-num px-2 py-2 text-right">{human(l.openingBase ?? 0, item)}</td>
                    <td className="hos-num px-2 py-2 text-right text-[var(--hos-emerald)]">{human(l.receivedBase ?? 0, item)}</td>
                    <td className="hos-num px-2 py-2 text-right">{human(l.soldBase ?? 0, item)}</td>
                    <td className="hos-num px-2 py-2 text-right">{human(l.issuedBase ?? 0, item)}</td>
                    <td className="hos-num px-2 py-2 text-right">{human(l.expectedBase ?? 0, item)}</td>
                    <td className="hos-num px-2 py-2 text-right font-semibold">{human(l.countedBase, item)}</td>
                    <td
                      className={[
                        "hos-num px-2 py-2 text-right font-bold",
                        v < -1e-6 ? "text-[var(--hos-ruby)]" : v > 1e-6 ? "text-[var(--hos-emerald)]" : "text-[var(--hos-ink-3)]",
                      ].join(" ")}
                    >
                      {Math.abs(v) < 1e-6 ? "OK" : `${v < 0 ? "Short" : "Over"} ${human(Math.abs(v), item)}`}
                      {l.varianceNu ? <div className="text-[10.5px] font-semibold">{formatNu(Math.abs(l.varianceNu))}</div> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {count.status === "submitted" && canManage ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button onClick={onAccept} disabled={pending} data-testid="bar-count-accept">
            {pending ? "Accepting…" : "Accept & journal gaps"}
          </Button>
          <span className="text-[12px] text-[var(--hos-ink-3)]">
            Each gap becomes a count journal. Sales and purchases are never edited.
          </span>
        </div>
      ) : null}
    </div>
  );
}
