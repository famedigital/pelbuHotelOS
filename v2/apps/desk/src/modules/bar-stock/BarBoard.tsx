import { AlertTriangle, RefreshCw, Wine } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge, Button, EmptyState, KpiCard } from "@hos-v2/ui";
import { commandsInFlightCount } from "../../lib/api";
import { formatNu } from "../../lib/front-office-store";
import {
  BAR_GROUP_LABEL,
  BAR_GROUPS,
  baseToHuman,
  fetchBarBoard,
  fetchSkuTimeline,
  fmtNum,
  ISSUE_REASON_LABEL,
  updateBarSku,
  type BarBoard as BoardData,
  type BarBoardItem,
  type BarGroup,
  type BarIssueReason,
  type BarMove,
} from "../../lib/bar-stock-api";
import { Bottle3DGauge, shortTime } from "./bar-ui";

type Chip = "all" | "low" | "variance" | "oversold";

const POLL_MS = 20_000;

/** Live per-bottle shelf, sold, issued and last-count variance. Managers only (server-gated). */
export function BarBoard({
  onLogIssue,
  onForbidden,
  refreshKey,
}: {
  onLogIssue: (skuId: string | null) => void;
  onForbidden: () => void;
  refreshKey: number;
}) {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chip, setChip] = useState<Chip>("all");
  const [group, setGroup] = useState<BarGroup | null>(null);
  const [q, setQ] = useState("");
  const [setup, setSetup] = useState(false);
  const [openSku, setOpenSku] = useState<string | null>(null);
  const savingRef = useRef(false);

  const load = useCallback(
    async (quiet: boolean) => {
      if (quiet && (savingRef.current || commandsInFlightCount() > 0 || document.hidden)) return;
      const res = await fetchBarBoard({ group: group ?? undefined, q, includeUntracked: setup });
      if (!res.ok) {
        if (res.code === "FORBIDDEN") {
          onForbidden();
          return;
        }
        if (!quiet) setError(res.error);
        else console.error("[bar-board] poll failed", res.error);
        return;
      }
      setError(null);
      setBoard(res.data);
    },
    [group, q, setup, onForbidden],
  );

  useEffect(() => {
    const t = window.setTimeout(() => void load(false), q ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [load, q, refreshKey]);

  useEffect(() => {
    const t = window.setInterval(() => void load(true), POLL_MS);
    return () => window.clearInterval(t);
  }, [load]);

  const items = useMemo(() => {
    const all = board?.items ?? [];
    if (chip === "low") return all.filter((i) => i.belowPar || i.shelf.negative);
    if (chip === "variance") return all.filter((i) => (i.lastVarianceBase ?? 0) < -1e-6);
    if (chip === "oversold") return all.filter((i) => i.oversoldSinceCount > 0);
    return all;
  }, [board, chip]);

  const kpi = useMemo(() => {
    const all = (board?.items ?? []).filter((i) => i.trackBar);
    const soldNu = all.reduce((s, i) => {
      if (i.unit === "ml" && i.pegPriceNu) return s + (i.soldTodayBase / i.pourMl) * i.pegPriceNu;
      if (i.unit === "bottle" && i.sellPriceNu) return s + i.soldTodayBase * i.sellPriceNu;
      return s;
    }, 0);
    return {
      tracked: all.length,
      low: all.filter((i) => i.belowPar).length,
      short: all.filter((i) => (i.lastVarianceBase ?? 0) < -1e-6).length,
      lastShortNu: all.reduce((s, i) => s + Math.min(0, i.lastVarianceNu ?? 0), 0),
      oversold: all.reduce((s, i) => s + i.oversoldSinceCount, 0),
      soldNu,
    };
  }, [board]);

  const open = items.find((i) => i.skuId === openSku) ?? null;

  if (error && !board) {
    return (
      <EmptyState
        title="Bar board unavailable"
        description={error}
        action={
          <Button variant="secondary" onClick={() => void load(false)}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-3" data-testid="bar-board">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label="Bottles tracked" value={kpi.tracked} delta={board?.lastCountAt ? `Last count ${shortTime(board.lastCountAt)}` : "No count yet"} />
        <KpiCard label="Sold today (menu value)" value={formatNu(kpi.soldNu)} delta="Pegs + bottles billed" />
        <KpiCard label="Short at last count" value={kpi.short} delta={kpi.lastShortNu < 0 ? formatNu(-kpi.lastShortNu) : "Nu 0"} tile={kpi.short > 0 ? 4 : undefined} />
        <KpiCard label="Below par" value={kpi.low} delta="Reorder" />
        <KpiCard label="Oversold since count" value={kpi.oversold} delta="Manager overrides" />
      </div>

      {board?.openCount ? (
        <div className="flex items-center gap-2 rounded-xl border border-[var(--hos-brass)] bg-[var(--hos-tile-1,#f7e5b2)] px-3 py-2 text-[12.5px] font-semibold text-[var(--hos-ink)]">
          <AlertTriangle className="size-4" aria-hidden />
          A bar count is {board.openCount.status === "draft" ? "in progress" : "signed and waiting for your accept"} — see the Shift count tab.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ["all", "All"],
            ["low", "Low"],
            ["variance", "Variance"],
            ["oversold", "Oversold"],
          ] as const
        ).map(([id, label]) => (
          <ChipBtn key={id} active={chip === id} onClick={() => setChip(id)} testId={`bar-chip-${id}`}>
            {label}
          </ChipBtn>
        ))}
        <span className="mx-1 h-5 w-px bg-[var(--hos-line)]" aria-hidden />
        {BAR_GROUPS.map((g) => (
          <ChipBtn key={g} active={group === g} onClick={() => setGroup(group === g ? null : g)}>
            {BAR_GROUP_LABEL[g]}
          </ChipBtn>
        ))}
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setQ("");
              e.currentTarget.blur();
            }
          }}
          placeholder="Search bottle…"
          className="ml-auto h-9 min-w-[180px] rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 text-sm outline-none focus:border-[var(--hos-primary)]"
        />
        <Button variant={setup ? "primary" : "secondary"} size="sm" onClick={() => setSetup((s) => !s)} data-testid="bar-setup-toggle">
          {setup ? "Done setup" : "Setup bottles"}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => void load(false)} aria-label="Refresh">
          <RefreshCw className="size-3.5" aria-hidden />
        </Button>
        <Button size="sm" onClick={() => onLogIssue(null)} data-testid="bar-log-issue">
          Staff drink / spill / comp
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
        {items.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title={board ? "No bottles here" : "Loading the bar…"}
              description={
                board && (board.items.length === 0 && !setup)
                  ? "Turn on tracking for spirits and beer to put them on the bar board."
                  : "Change the filter."
              }
              action={
                board && board.items.length === 0 && !setup ? (
                  <Button onClick={() => setSetup(true)}>Setup bottles</Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <table className="w-full min-w-[980px] text-left text-[12.5px]" data-testid="bar-board-table">
            <thead className="sticky top-0 z-10 bg-[var(--hos-cell)]">
              <tr className="border-b border-[var(--hos-line)] text-[10.5px] uppercase tracking-[0.04em] text-[var(--hos-ink-3)]">
                <th className="px-3 py-2.5">Bottle</th>
                <th className="px-3 py-2.5">Size</th>
                <th className="px-3 py-2.5 text-right">Cartons</th>
                <th className="px-3 py-2.5 text-right">Bottles</th>
                <th className="px-3 py-2.5 text-right">Open</th>
                <th className="px-3 py-2.5 text-right">Total pegs</th>
                <th className="px-3 py-2.5 text-right">Sold today</th>
                <th className="px-3 py-2.5 text-right">Issued*</th>
                <th className="px-3 py-2.5 text-right">Last variance</th>
                <th className="px-3 py-2.5 text-right">Par</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hos-line)]">
              {items.map((i) => (
                <BoardRow key={i.skuId} item={i} active={openSku === i.skuId} onOpen={() => setOpenSku(i.skuId)} />
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
        *Issued = staff drinks, spills, comps and breakage since the last accepted count. Click a bottle for its full trail.
      </p>

      {open ? (
        <SkuSheet
          item={open}
          onClose={() => setOpenSku(null)}
          onLogIssue={() => onLogIssue(open.skuId)}
          onSaved={() => void load(false)}
          savingRef={savingRef}
        />
      ) : null}
    </div>
  );
}

function ChipBtn({
  active,
  onClick,
  children,
  testId,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={[
        "h-8 rounded-full border px-3 text-[12px] font-semibold",
        active
          ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
          : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)] hover:bg-[var(--hos-canvas-2)]",
      ].join(" ")}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

function bottleFillPct(i: BarBoardItem): number {
  if (i.shelf.negative) return 0;
  if (i.unit === "ml" && i.bottleMl && i.bottleMl > 0) {
    if (i.shelf.openMl > 0) return Math.round((i.shelf.openMl / i.bottleMl) * 100);
    return i.shelf.fullBottles > 0 ? 100 : 0;
  }
  if (i.parLevelBase > 0 && i.bottleMl) {
    return Math.min(100, Math.round(((i.shelf.fullBottles || 0) / (i.parLevelBase / i.bottleMl)) * 100));
  }
  return i.shelf.fullBottles > 0 ? 100 : 0;
}

function bottleColor(group: BarGroup | null | undefined, belowPar: boolean): "amber" | "gold" | "emerald" | "ruby" | "clear" {
  if (belowPar) return "ruby";
  if (group === "whisky" || group === "rum") return "amber";
  if (group === "beer") return "gold";
  if (group === "wine") return "ruby";
  if (group === "vodka" || group === "gin" || group === "local_ara") return "clear";
  return "emerald";
}

function BoardRow({ item: i, active, onOpen }: { item: BarBoardItem; active: boolean; onOpen: () => void }) {
  const v = i.lastVarianceBase;
  const short = v != null && v < -1e-6;
  const over = v != null && v > 1e-6;
  const fillPct = bottleFillPct(i);
  const tint = bottleColor(i.barGroup, i.belowPar || i.shelf.negative);
  return (
    <tr
      onClick={onOpen}
      className={[
        "cursor-pointer",
        active ? "bg-[var(--hos-canvas-2)]" : "hover:bg-[rgba(17,17,17,0.03)]",
        i.trackBar ? "" : "opacity-60",
      ].join(" ")}
      data-testid={`bar-row-${i.code}`}
    >
      <td className="px-3 py-2">
        <div className="flex items-center gap-2.5">
          <Bottle3DGauge pct={fillPct} color={tint} size="sm" label={`${i.name} ${fillPct}%`} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <strong className="text-[var(--hos-ink)]">{i.name}</strong>
              {i.oversoldSinceCount > 0 ? <Badge tone="danger">Oversold ×{i.oversoldSinceCount}</Badge> : null}
              {!i.trackBar ? <Badge tone="muted">Not on board</Badge> : null}
            </div>
            <div className="text-[10.5px] text-[var(--hos-ink-3)]">
              {i.code}
              {i.barGroup ? ` · ${BAR_GROUP_LABEL[i.barGroup]}` : ""}
              {i.unit === "ml" && i.shelf.openMl > 0 ? ` · Open ${fillPct}%` : ""}
            </div>
          </div>
        </div>
      </td>
      <td className="px-3 py-2.5 text-[var(--hos-ink-2)]">
        {i.bottleMl ? `${i.bottleMl} ml` : "bottle"}
        {i.caseSize ? <span className="text-[var(--hos-ink-3)]"> · {i.caseSize}/ctn</span> : null}
      </td>
      <td className="hos-num px-3 py-2.5 text-right">{i.caseSize ? i.shelf.cartons : "—"}</td>
      <td className="hos-num px-3 py-2.5 text-right font-semibold" data-testid={`bar-row-bottles-${i.code}`}>
        {i.shelf.negative ? <span className="text-[var(--hos-ruby)]">below 0</span> : i.shelf.bottles}
      </td>
      <td className="hos-num px-3 py-2.5 text-right">
        {i.unit === "ml" && i.shelf.openMl > 0 ? `${i.shelf.openPegs} pegs` : "—"}
      </td>
      <td className="hos-num px-3 py-2.5 text-right" data-testid={`bar-row-pegs-${i.code}`}>
        {i.shelf.totalPegs ?? `${i.shelf.fullBottles} btl`}
      </td>
      <td className="hos-num px-3 py-2.5 text-right">{baseToHuman(i.soldTodayBase, i)}</td>
      <td className="hos-num px-3 py-2.5 text-right">
        {i.issuedSinceCountBase > 0 ? baseToHuman(i.issuedSinceCountBase, i) : "—"}
      </td>
      <td
        className={[
          "hos-num px-3 py-2.5 text-right font-semibold",
          short ? "text-[var(--hos-ruby)]" : over ? "text-[var(--hos-emerald)]" : "text-[var(--hos-ink-3)]",
        ].join(" ")}
        data-testid={`bar-row-variance-${i.code}`}
      >
        {v == null ? "—" : short ? `Short ${baseToHuman(-v, i)}` : over ? `Over ${baseToHuman(v, i)}` : "OK"}
        {i.lastVarianceNu ? <div className="text-[10.5px]">{formatNu(Math.abs(i.lastVarianceNu))}</div> : null}
      </td>
      <td className="hos-num px-3 py-2.5 text-right">
        {i.parLevelBase > 0 ? (
          <span className={i.belowPar ? "font-semibold text-[var(--hos-ruby)]" : ""}>
            {i.bottleMl ? fmtNum(i.parLevelBase / i.bottleMl) : fmtNum(i.parLevelBase)} btl
            {i.belowPar ? " · low" : ""}
          </span>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}

const MOVE_LABEL: Record<string, string> = {
  sale: "Sold",
  receive: "Received",
  opening: "Opening",
  issue: "Issued",
  count: "Count journal",
  adjust: "Adjust",
  waste: "Waste",
};

/** In-sheet side panel (no stacked dialog): trail + bar settings for one bottle. */
function SkuSheet({
  item,
  onClose,
  onLogIssue,
  onSaved,
  savingRef,
}: {
  item: BarBoardItem;
  onClose: () => void;
  onLogIssue: () => void;
  onSaved: () => void;
  savingRef: React.MutableRefObject<boolean>;
}) {
  const [moves, setMoves] = useState<BarMove[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [track, setTrack] = useState(item.trackBar);
  const [group, setGroup] = useState<BarGroup | "">(item.barGroup ?? "");
  const [par, setPar] = useState(item.parLevelBase > 0 ? fmtNum(item.bottleMl ? item.parLevelBase / item.bottleMl : item.parLevelBase) : "");
  const [shelfOrder, setShelfOrder] = useState(String(item.shelfOrder));
  const [peg, setPeg] = useState(item.pegPriceNu != null ? String(item.pegPriceNu) : "");
  const [bottle, setBottle] = useState(item.sellPriceNu != null ? String(item.sellPriceNu) : "");

  useEffect(() => {
    let alive = true;
    setMoves(null);
    void fetchSkuTimeline(item.skuId).then((res) => {
      if (!alive) return;
      if (!res.ok) setError(res.error);
      else {
        setError(null);
        setMoves(res.data.moves);
      }
    });
    return () => {
      alive = false;
    };
  }, [item.skuId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = () =>
    start(async () => {
      const parNum = par.trim() === "" ? 0 : Number(par);
      const pegNum = peg.trim() === "" ? null : Number(peg);
      const btlNum = bottle.trim() === "" ? null : Number(bottle);
      if (![parNum, Number(shelfOrder)].every(Number.isFinite) || (pegNum != null && !Number.isFinite(pegNum)) || (btlNum != null && !Number.isFinite(btlNum))) {
        toast.error("Numbers only in par, order and prices");
        return;
      }
      savingRef.current = true;
      const res = await updateBarSku({
        skuId: item.skuId,
        trackBar: track,
        barGroup: group === "" ? null : group,
        parLevel: item.bottleMl ? parNum * item.bottleMl : parNum,
        shelfOrder: Math.max(0, Math.round(Number(shelfOrder))),
        pegPriceNu: pegNum,
        sellPriceNu: btlNum,
      });
      savingRef.current = false;
      if (!res.ok) {
        toast.error(`Not saved: ${res.error}`);
        return;
      }
      toast.success(`${item.name} saved`);
      onSaved();
    });

  const human = (base: number) => baseToHuman(Math.abs(base), item);
  const raw = (s: string) => s.replace(/[^\d.]/g, "");

  return (
    <aside
      className="absolute inset-y-0 right-0 z-20 flex w-full max-w-[440px] flex-col gap-3 overflow-auto rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4 shadow-[var(--hos-elevated-shadow)]"
      aria-label={`${item.name} trail`}
      data-testid="bar-sku-sheet"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="m-0 text-[16px] font-bold text-[var(--hos-ink)]">{item.name}</h2>
          <p className="m-0 text-[12px] text-[var(--hos-ink-3)]">
            {item.shelf.negative ? "Below zero — count needed" : `${item.shelf.fullBottles} full btl`}
            {item.unit === "ml" ? ` · ${item.shelf.totalPegs ?? 0} pegs total` : ""}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      <Button size="sm" onClick={onLogIssue}>
        Log staff drink / spill for this bottle
      </Button>

      <details className="rounded-xl border border-[var(--hos-line)] p-3" open={!item.trackBar}>
        <summary className="cursor-pointer text-[13px] font-semibold text-[var(--hos-ink)]">Bar settings</summary>
        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] font-semibold text-[var(--hos-ink-2)]">
          <label className="col-span-2 flex items-center gap-2 text-[12.5px]">
            <input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} data-testid="bar-sku-track" />
            On the bar board &amp; shift count
          </label>
          <label className="flex flex-col gap-1">
            Group
            <select
              value={group}
              onChange={(e) => setGroup(e.target.value as BarGroup | "")}
              className="h-9 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 text-sm"
            >
              <option value="">—</option>
              {BAR_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {BAR_GROUP_LABEL[g]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Par (bottles)
            <input inputMode="decimal" value={par} onChange={(e) => setPar(raw(e.target.value))} className="hos-num h-9 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 text-sm" />
          </label>
          <label className="flex flex-col gap-1">
            Shelf order
            <input inputMode="numeric" value={shelfOrder} onChange={(e) => setShelfOrder(e.target.value.replace(/\D/g, ""))} className="hos-num h-9 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 text-sm" />
          </label>
          {item.unit === "ml" ? (
            <label className="flex flex-col gap-1">
              Peg price (Nu)
              <input inputMode="decimal" value={peg} onChange={(e) => setPeg(raw(e.target.value))} className="hos-num h-9 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 text-sm" />
            </label>
          ) : null}
          <label className="flex flex-col gap-1">
            Bottle price (Nu)
            <input inputMode="decimal" value={bottle} onChange={(e) => setBottle(raw(e.target.value))} className="hos-num h-9 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 text-sm" />
          </label>
        </div>
        <Button className="mt-3" size="sm" onClick={save} disabled={pending} data-testid="bar-sku-save">
          {pending ? "Saving…" : "Save settings"}
        </Button>
      </details>

      <div className="flex flex-col gap-1">
        <h3 className="m-0 text-[13px] font-bold text-[var(--hos-ink)]">Trail</h3>
        {error ? <p className="m-0 text-[12px] text-[var(--hos-ruby)]">{error}</p> : null}
        {moves == null && !error ? <div className="h-24 animate-pulse rounded-xl bg-[var(--hos-canvas-2)]" aria-busy /> : null}
        {moves && moves.length === 0 ? (
          <p className="m-0 text-[12px] text-[var(--hos-ink-3)]">No movements yet. Receive a purchase or run an opening count.</p>
        ) : null}
        <ol className="m-0 flex list-none flex-col divide-y divide-[var(--hos-line)] p-0">
          {(moves ?? []).map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-2 py-2 text-[12px]">
              <div className="min-w-0">
                <div className="font-semibold text-[var(--hos-ink)]">
                  {MOVE_LABEL[m.kind] ?? m.kind}
                  {m.kind === "issue" && m.reason && m.reason in ISSUE_REASON_LABEL
                    ? ` · ${ISSUE_REASON_LABEL[m.reason as BarIssueReason]}`
                    : ""}
                  {m.oversold ? <Badge tone="danger" className="ml-1">Oversold</Badge> : null}
                </div>
                <div className="truncate text-[11px] text-[var(--hos-ink-3)]">
                  {shortTime(m.at)}
                  {m.by ? ` · ${m.by}` : ""}
                  {m.billNo ? ` · bill ${m.billNo}` : ""}
                  {m.tableLabel ? ` · ${m.tableLabel}` : ""}
                  {m.forStaff ? ` · for ${m.forStaff}` : ""}
                  {m.approvedBy ? ` · ok'd by ${m.approvedBy}` : ""}
                </div>
                {m.note ? <div className="truncate text-[11px] text-[var(--hos-ink-3)]">{m.note}</div> : null}
              </div>
              <span
                className={[
                  "hos-num shrink-0 font-bold",
                  m.qtyBase < 0 ? "text-[var(--hos-ruby)]" : "text-[var(--hos-emerald)]",
                ].join(" ")}
              >
                {m.qtyBase < 0 ? "−" : "+"}
                {human(m.qtyBase)}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}
