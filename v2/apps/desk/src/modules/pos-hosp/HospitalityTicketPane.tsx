import { ArrowRightLeft, Check, Flame, Banknote, Printer, X } from "lucide-react";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";
import type { FloorCheckDto } from "../../lib/pos-hosp/hospitality-client";

type Props = {
  check: FloorCheckDto | null;
  tableLabel: string;
  fireStatus: string;
  firing: boolean;
  clearing?: boolean;
  movingTable?: boolean;
  reprinting?: boolean;
  onFire: () => void;
  /** Re-print already-fired kitchen slips (paper jam / lost copy). */
  onReprintKot?: () => void;
  onTender: () => void;
  /** Shown on the right only when nothing has been fired. */
  onClear?: () => void;
  /** Move open ticket to another free table. */
  onChangeTable?: () => void;
  onReviewPending?: (approvals: Array<{ lineId: string; decision: "approve" | "reject" }>) => void;
  onChangeLine?: (line: {
    lineId: string;
    name: string;
    qty: number;
    fired: boolean;
    priceNu: number;
  }) => void;
  onCancelLine?: (lineId: string) => void;
  /** Void = cancel a fired line (Owner PIN). Never opens Change. */
  onVoidLine?: (line: { lineId: string; name: string; qty: number }) => void;
  /** Alt+L menu sidebar */
  onOpenMenu?: () => void;
};

export function HospitalityTicketPane({
  check,
  tableLabel,
  fireStatus,
  firing,
  clearing,
  movingTable,
  reprinting,
  onFire,
  onReprintKot,
  onTender,
  onClear,
  onChangeTable,
  onReviewPending,
  onChangeLine,
  onCancelLine,
  onVoidLine,
  onOpenMenu,
}: Props) {
  const lines = check?.lines.filter((l) => l.lineStatus === "approved") ?? [];
  const pending = check?.lines.filter((l) => l.lineStatus === "pending") ?? [];
  const dueNu = check?.dueNu ?? 0;
  const unfired = lines.some((l) => l.qty > l.firedQty);
  const unfiredCount = lines.reduce((n, l) => n + Math.max(0, l.qty - l.firedQty), 0);
  const hasFired = (check?.lines ?? []).some((l) => l.firedQty > 0);
  const canClear = Boolean(check && onClear && !hasFired);
  const channel = String(check?.channel || "dine-in");
  const channelLabel =
    channel === "takeaway" ? "Takeaway" : channel === "delivery" ? "Delivery" : "Table";

  return (
    <div
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-white dark:bg-slate-950"
      data-testid="hospitality-ticket-pane"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 dark:border-white/10">
        <div className="min-w-0">
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            {channelLabel}
          </p>
          <p className="font-display truncate text-xl font-semibold leading-tight tracking-tight text-slate-900 dark:text-white">
            {tableLabel || "—"}
          </p>
          <p className="text-[11px] text-slate-400">
            {lines.length
              ? `${lines.length} items${unfiredCount ? ` · ${unfiredCount} to send` : " · kitchen clear"}`
              : pending.length
                ? "Guest QR waiting"
                : "Empty · Alt+L"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenMenu ? (
            <button
              type="button"
              data-testid="hospitality-menu-alt-l"
              className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[10px] font-semibold text-white cursor-pointer dark:bg-white dark:text-slate-900"
              onClick={() => {
                playMechanicalClick();
                onOpenMenu();
              }}
              title="Alt+L"
            >
              Menu · Alt+L
            </button>
          ) : null}
          {check && onChangeTable ? (
            <button
              type="button"
              disabled={movingTable || firing || clearing}
              data-testid="hospitality-change-table"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200/80 disabled:opacity-35 cursor-pointer dark:bg-slate-900 dark:text-slate-200 dark:ring-white/10"
              onClick={() => {
                playMechanicalClick();
                onChangeTable();
              }}
              title="Move party to another table"
            >
              <ArrowRightLeft className="h-3 w-3" />
              {movingTable ? "…" : "Table"}
            </button>
          ) : null}
          {fireStatus ? (
            <span className="rounded-lg bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              {fireStatus}
            </span>
          ) : null}
          {canClear ? (
            <button
              type="button"
              disabled={clearing || firing}
              data-testid="hospitality-clear"
              className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200/80 disabled:opacity-35 cursor-pointer dark:bg-rose-950/40 dark:text-rose-200 dark:ring-rose-500/30"
              onClick={() => {
                playMechanicalClick();
                onClear?.();
              }}
            >
              {clearing ? "…" : "Clear"}
            </button>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-1.5 py-1">
        {pending.length ? (
          <div
            className="mb-2 rounded-xl bg-amber-50 px-2.5 py-2 ring-1 ring-amber-200/80 dark:bg-amber-950/30 dark:ring-amber-500/30"
            data-testid="hospitality-pending-qr"
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-800 dark:text-amber-200">
              Guest QR · {pending.length} pending
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {pending.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-amber-950 dark:text-amber-50">
                      {l.name}
                    </p>
                    <p className="text-[10px] text-amber-800/70 dark:text-amber-200/70">
                      ×{l.qty}
                      {l.note ? ` · ${l.note}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      className="rounded-lg bg-emerald-700 p-1.5 text-white cursor-pointer"
                      aria-label={`Approve ${l.name}`}
                      onClick={() => {
                        playMechanicalClick();
                        onReviewPending?.([{ lineId: l.id, decision: "approve" }]);
                      }}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-700 px-2 text-[10px] font-semibold text-white cursor-pointer"
                      aria-label={`Cancel ${l.name}`}
                      onClick={() => {
                        playMechanicalClick();
                        onReviewPending?.([{ lineId: l.id, decision: "reject" }]);
                      }}
                    >
                      <X className="h-3 w-3" />
                      Cancel
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {pending.length > 1 ? (
              <button
                type="button"
                className="mt-2 w-full rounded-lg bg-slate-900 py-2 text-[11px] font-semibold text-white cursor-pointer"
                onClick={() => {
                  playMechanicalClick();
                  onReviewPending?.(
                    pending.map((l) => ({ lineId: l.id, decision: "approve" as const })),
                  );
                }}
              >
                Approve all
              </button>
            ) : null}
          </div>
        ) : null}

        {lines.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {lines.map((l) => {
              const fired = l.firedQty >= l.qty;
              const partial = l.firedQty > 0 && !fired;
              return (
                <li key={l.id} className="flex items-start justify-between gap-2 px-1.5 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-[13px] font-medium leading-snug text-slate-900 dark:text-white">
                        {l.name}
                      </p>
                      <p className="shrink-0 font-mono text-[12px] font-semibold tabular-nums text-slate-900 dark:text-white">
                        Nu {(l.qty * l.priceNu).toFixed(0)}
                      </p>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">×{l.qty}</span>
                      <span
                        className={`text-[10px] font-semibold ${
                          fired
                            ? "text-emerald-600 dark:text-emerald-400"
                            : partial
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-[color:var(--jewel-saffron)]"
                        }`}
                      >
                        {fired ? "Sent" : partial ? `${l.firedQty}/${l.qty} sent` : "Hold"}
                      </span>
                      {l.note ? (
                        <span className="truncate text-[10px] text-slate-400">{l.note}</span>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {onChangeLine ? (
                        <button
                          type="button"
                          data-testid={`hospitality-change-${l.id}`}
                          className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 cursor-pointer dark:bg-white/10 dark:text-slate-200"
                          onClick={() => {
                            playMechanicalClick();
                            onChangeLine({
                              lineId: l.id,
                              name: l.name,
                              qty: l.qty,
                              fired: l.firedQty > 0,
                              priceNu: l.priceNu,
                            });
                          }}
                        >
                          Change
                        </button>
                      ) : null}
                      {onCancelLine && l.firedQty <= 0 ? (
                        <button
                          type="button"
                          data-testid={`hospitality-cancel-${l.id}`}
                          className="inline-flex items-center gap-0.5 rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200/70 cursor-pointer dark:bg-rose-950/40 dark:text-rose-200 dark:ring-rose-500/30"
                          onClick={() => {
                            playMechanicalClick();
                            onCancelLine(l.id);
                          }}
                        >
                          <X className="h-3 w-3" />
                          Cancel
                        </button>
                      ) : null}
                      {onVoidLine && l.firedQty > 0 ? (
                        <button
                          type="button"
                          data-testid={`hospitality-void-${l.id}`}
                          className="inline-flex items-center gap-0.5 rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200/70 cursor-pointer dark:bg-rose-950/40 dark:text-rose-200 dark:ring-rose-500/30"
                          onClick={() => {
                            playMechanicalClick();
                            onVoidLine({
                              lineId: l.id,
                              name: l.name,
                              qty: l.qty,
                            });
                          }}
                        >
                          <X className="h-3 w-3" />
                          Void
                        </button>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : !pending.length ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <p className="text-[13px] font-medium text-slate-300 dark:text-slate-600">Ticket empty</p>
            <p className="mt-0.5 text-[11px] text-slate-400">Alt+L · pick dishes</p>
          </div>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-slate-100 bg-[#f8f8f7] px-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 dark:border-white/10 dark:bg-slate-900/60">
        <div className="mb-2 flex items-baseline justify-between px-0.5">
          <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Due
          </span>
          <span className="font-display text-xl font-semibold tabular-nums tracking-tight text-slate-900 dark:text-white">
            Nu {dueNu.toFixed(0)}
          </span>
        </div>
        <div
          className={`grid gap-1.5 ${
            canClear
              ? "grid-cols-3"
              : hasFired && onReprintKot
                ? "grid-cols-3"
                : "grid-cols-2"
          }`}
        >
          <button
            type="button"
            disabled={!unfired || firing || reprinting || !check}
            data-testid="hospitality-fire"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-[color:var(--jewel-saffron)] px-2 py-2.5 text-[12px] font-semibold text-slate-950 transition-transform active:scale-[0.98] disabled:opacity-35 cursor-pointer"
            onClick={() => {
              playMechanicalClick();
              onFire();
            }}
          >
            <Flame className="h-3.5 w-3.5" />
            {firing ? "…" : unfiredCount ? `Send ${unfiredCount}` : "Send"}
          </button>
          {hasFired && onReprintKot ? (
            <button
              type="button"
              disabled={firing || reprinting || !check}
              data-testid="hospitality-reprint-kot"
              title="Reprint kitchen ticket"
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-white px-2 py-2.5 text-[12px] font-semibold text-slate-800 ring-1 ring-slate-900/10 transition-transform active:scale-[0.98] disabled:opacity-35 cursor-pointer dark:bg-slate-900 dark:text-slate-100 dark:ring-white/10"
              onClick={() => {
                playMechanicalClick();
                onReprintKot();
              }}
            >
              <Printer className="h-3.5 w-3.5" />
              {reprinting ? "…" : "Reprint"}
            </button>
          ) : null}
          <button
            type="button"
            disabled={!check || lines.length === 0 || reprinting}
            data-testid="hospitality-tender"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-[color:var(--jewel-pine)] px-2 py-2.5 text-[12px] font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-35 cursor-pointer"
            onClick={() => {
              playMechanicalClick();
              onTender();
            }}
          >
            <Banknote className="h-3.5 w-3.5" />
            Pay · F10
          </button>
          {canClear ? (
            <button
              type="button"
              disabled={clearing || firing || reprinting}
              data-testid="hospitality-clear-footer"
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-rose-50 px-2 py-2.5 text-[12px] font-semibold text-rose-700 ring-1 ring-rose-200/80 disabled:opacity-35 cursor-pointer dark:bg-rose-950/40 dark:text-rose-200 dark:ring-rose-500/30"
              onClick={() => {
                playMechanicalClick();
                onClear?.();
              }}
            >
              {clearing ? "…" : "Clear"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
