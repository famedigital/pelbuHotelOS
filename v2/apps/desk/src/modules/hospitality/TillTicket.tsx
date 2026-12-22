/** Exact port of C:\GitHub\POS\components\hospitality\till-ticket.tsx */
import type { RefObject } from "react";
import type { CheckLine, OpenCheck } from "../../lib/hospitality/types";

function money(n: number) {
  return n.toLocaleString("en-BT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export type TicketBill = {
  foodNu: number;
  serviceNu: number;
  packageNu: number;
  deliveryNu: number;
  gstNu: number;
  dueNu: number;
};

function lineStatusTag(line: CheckLine): { label: string; tone: "pending" | "fired" | "delivered" | "rejected" | "" } {
  if (line.lineStatus === "pending") return { label: "Pending", tone: "pending" };
  if (line.lineStatus === "rejected") return { label: "Rejected", tone: "rejected" };
  if (line.deliveredQty > 0 && line.deliveredQty >= line.firedQty && line.firedQty > 0) {
    return { label: "Delivered", tone: "delivered" };
  }
  if (line.firedQty > 0) return { label: "Fired", tone: "fired" };
  return { label: "", tone: "" };
}

function statusChipClass(tone: ReturnType<typeof lineStatusTag>["tone"]) {
  if (tone === "pending") {
    return "bg-[var(--saffron-wash)] text-[var(--saffron-ink)] ring-1 ring-[var(--saffron)]";
  }
  if (tone === "fired") {
    return "bg-[color-mix(in_srgb,var(--pine)_14%,var(--paper))] text-[var(--pine)] ring-1 ring-[var(--pine)]/30";
  }
  if (tone === "delivered") {
    return "bg-[var(--paper-2)] text-[var(--ink-mute)] ring-1 ring-[var(--line)]";
  }
  if (tone === "rejected") {
    return "bg-[color-mix(in_srgb,var(--danger)_12%,var(--paper))] text-[var(--danger)] ring-1 ring-[var(--danger)]/30";
  }
  return "";
}

function channelLabel(check: OpenCheck) {
  if (check.tableName && check.channel === "dine-in") return "Dine-in";
  if (check.channel === "takeaway") return "Takeaway";
  if (check.channel === "delivery") return "Delivery";
  if (check.channel === "dine-in") return "Walk-in";
  return check.channel;
}

export function TillTicket({
  check,
  bill,
  selectedId,
  pending,
  guestsPresent,
  journal,
  pin,
  roomNo,
  roomCharge,
  kotOn,
  confirmWa,
  confirmMail,
  ticketRef,
  onSelectLine,
  onBump,
  onGuestsPresent,
  onApprove,
  onReject,
  onFire,
  onDeliver,
  onTenderCash,
  onTenderQr,
  onJournal,
  onPin,
  onRoomNo,
  onGuestPhone,
}: {
  check: OpenCheck;
  bill: TicketBill | null;
  selectedId: string | null;
  pending: CheckLine[];
  guestsPresent: boolean;
  journal: string;
  pin: string;
  roomNo: string;
  roomCharge?: boolean;
  kotOn?: boolean;
  confirmWa?: string | null;
  confirmMail?: string | null;
  ticketRef?: RefObject<HTMLElement | null>;
  onSelectLine: (id: string) => void;
  onBump: (delta: number) => void;
  onGuestsPresent: (v: boolean) => void;
  onApprove: () => void;
  onReject: () => void;
  onFire: () => void;
  onDeliver: () => void;
  onTenderCash: () => void;
  onTenderQr: () => void;
  onJournal: (v: string) => void;
  onPin: (v: string) => void;
  onRoomNo: (v: string) => void;
  onGuestPhone: (v: string) => void;
}) {
  const title =
    check.tableName && check.channel === "dine-in"
      ? `Table ${check.tableName}`
      : check.channel === "takeaway"
        ? "Takeaway"
        : check.channel === "delivery"
          ? "Delivery"
          : check.channel === "dine-in"
            ? "Walk-in"
            : check.channel;

  const lineCount = check.lines.filter((l) => l.lineStatus !== "rejected").length;
  const due = bill?.dueNu ?? 0;
  const canTender = due > 0;

  return (
    <aside
      ref={ticketRef}
      className="flex h-full min-h-0 w-full flex-col border-l border-[var(--line)] bg-[var(--paper)] md:w-[360px] lg:w-[400px]"
      data-testid="hosp-ticket"
      data-hosp-pane="ticket"
    >
      <header className="shrink-0 border-b border-[var(--line)] bg-[var(--paper)] px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-xl font-semibold leading-tight tracking-tight text-[var(--ink)]">
                {title}
              </h2>
              <span className="rounded-sm bg-[var(--paper-2)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--ink-mute)]">
                {channelLabel(check)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--ink-mute)]">
              {check.covers ? `${check.covers} covers · ` : ""}
              {lineCount} {lineCount === 1 ? "line" : "lines"}
              {check.guestPhone ? ` · ${check.guestPhone}` : ""}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[10px] font-medium tracking-[0.14em] text-[var(--ink-mute)] uppercase">Due</p>
            <p
              data-testid="hosp-due"
              className="text-2xl font-semibold leading-none tabular-nums text-[var(--pine)]"
            >
              {money(due)}
            </p>
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-[var(--ink-mute)]">F6 Fire · F7 Deliver · F10 Cash</p>
      </header>

      {pending.length ? (
        <div
          data-testid="pending-review"
          className="shrink-0 border-b border-[var(--saffron)] bg-[var(--saffron-wash)] px-3 py-2.5"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--saffron-ink)]">
            Guest QR · {pending.length} pending
            {check.guestPhone ? ` · ${check.guestPhone}` : ""}
          </p>
          <ul className="mt-1.5 grid gap-0.5 text-sm text-[var(--ink)]">
            {pending.map((line) => (
              <li key={line.id} className="flex justify-between gap-2">
                <span className="min-w-0 truncate">
                  {line.name}
                  {line.note ? (
                    <span className="text-[var(--ink-mute)]"> · {line.note}</span>
                  ) : null}
                </span>
                <span className="shrink-0 tabular-nums text-[var(--ink-mute)]">×{line.qty}</span>
              </li>
            ))}
          </ul>
          <label className="mt-2 flex min-h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid="guests-present"
              className="size-4 accent-[var(--pine)]"
              checked={guestsPresent}
              onChange={(e) => onGuestsPresent(e.target.checked)}
            />
            Guests are at this table
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              className="hosp-btn hosp-btn-pine h-11 text-xs"
              data-testid="approve-pending"
              onClick={onApprove}
            >
              [A] Approve &amp; Fire
            </button>
            <button
              type="button"
              className="hosp-btn hosp-btn-line h-11 text-xs"
              data-testid="reject-pending"
              onClick={onReject}
            >
              [R] Reject
            </button>
          </div>
          {confirmWa || confirmMail ? (
            <div className="mt-2 flex flex-wrap gap-3 text-sm">
              {confirmWa ? (
                <a
                  data-testid="confirm-whatsapp"
                  className="underline"
                  href={confirmWa}
                  target="_blank"
                  rel="noreferrer"
                >
                  WhatsApp confirm
                </a>
              ) : null}
              {confirmMail ? (
                <a data-testid="confirm-email" className="underline" href={confirmMail}>
                  Email confirm
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <ul className="min-h-0 flex-1 overflow-auto px-1.5 py-1.5 list-none m-0">
        {check.lines.length === 0 ? (
          <li className="flex h-full min-h-28 items-center justify-center px-4 text-center text-sm text-[var(--ink-mute)]">
            Tap a dish to start this check.
          </li>
        ) : (
          check.lines.map((line) => {
            const tag = lineStatusTag(line);
            const selected = selectedId === line.id;
            const rejected = line.lineStatus === "rejected";
            return (
              <li key={line.id} data-status={line.lineStatus} className="mb-0.5">
                <div
                  className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 border px-2 py-1.5 transition-colors ${
                    selected
                      ? "border-[var(--pine)] bg-[color-mix(in_srgb,var(--pine)_8%,var(--paper))]"
                      : "border-transparent hover:bg-[var(--paper-2)]"
                  } ${rejected ? "opacity-55" : ""}`}
                >
                  <button
                    type="button"
                    disabled={rejected}
                    aria-pressed={selected}
                    className="min-w-0 cursor-pointer text-left"
                    onClick={() => onSelectLine(line.id)}
                  >
                    <span className="flex items-start gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--ink)]">
                        {line.name}
                      </span>
                      {tag.label ? (
                        <span
                          className={`shrink-0 rounded-sm px-1 py-px text-[10px] font-medium uppercase tracking-wide ${statusChipClass(tag.tone)}`}
                        >
                          {tag.label}
                        </span>
                      ) : null}
                    </span>
                    {line.note ? (
                      <span className="mt-0.5 block truncate text-xs text-[var(--ink-mute)]">{line.note}</span>
                    ) : null}
                    <span className="mt-0.5 block text-xs tabular-nums text-[var(--ink-mute)]">
                      Nu {money(line.priceNu)} each
                    </span>
                  </button>
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-sm font-medium tabular-nums text-[var(--ink)]">
                      {rejected ? "—" : money(line.qty * line.priceNu)}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        className="hosp-btn hosp-btn-line size-9 shrink-0 px-0"
                        disabled={rejected}
                        aria-label={`Less ${line.name}`}
                        onClick={() => {
                          onSelectLine(line.id);
                          onBump(-1);
                        }}
                      >
                        −
                      </button>
                      <span className="w-7 text-center text-sm font-medium tabular-nums">{line.qty}</span>
                      <button
                        type="button"
                        className="hosp-btn hosp-btn-line size-9 shrink-0 px-0"
                        disabled={rejected}
                        aria-label={`More ${line.name}`}
                        onClick={() => {
                          onSelectLine(line.id);
                          onBump(1);
                        }}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })
        )}
      </ul>

      <div className="shrink-0 border-t border-[var(--line)] bg-[var(--paper)]">
        <div className="grid gap-1 px-3 py-2 text-sm">
          <div className="flex justify-between text-[var(--ink-mute)]">
            <span>Food</span>
            <span className="tabular-nums text-[var(--ink)]">{money(bill?.foodNu ?? 0)}</span>
          </div>
          {(bill?.packageNu ?? 0) > 0 ? (
            <div className="flex justify-between text-[var(--ink-mute)]" data-testid="package-fee">
              <span>Packaging</span>
              <span className="tabular-nums text-[var(--ink)]">{money(bill!.packageNu)}</span>
            </div>
          ) : null}
          {(bill?.deliveryNu ?? 0) > 0 ? (
            <div className="flex justify-between text-[var(--ink-mute)]">
              <span>Delivery</span>
              <span className="tabular-nums text-[var(--ink)]">{money(bill!.deliveryNu)}</span>
            </div>
          ) : null}
          {(bill?.serviceNu ?? 0) > 0 ? (
            <div className="flex justify-between text-[var(--ink-mute)]" data-testid="service-charge">
              <span>Service</span>
              <span className="tabular-nums text-[var(--ink)]">{money(bill!.serviceNu)}</span>
            </div>
          ) : null}
          <p className="text-xs text-[var(--ink-mute)]">
            GST 5% DRC included {money(bill?.gstNu ?? 0)}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-[var(--line)] px-3 py-2">
          <label className="grid gap-1 text-xs text-[var(--ink-mute)]">
            Guest phone
            <input
              aria-label="Guest phone"
              className="h-10 w-full border border-[var(--line)] bg-[var(--paper)] px-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--pine)]"
              defaultValue={check.guestPhone}
              onBlur={(e) => onGuestPhone(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-xs text-[var(--ink-mute)]">
            Manager PIN
            <input
              aria-label="Manager PIN"
              type="password"
              inputMode="numeric"
              className="h-10 w-full border border-[var(--line)] bg-[var(--paper)] px-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--pine)]"
              value={pin}
              onChange={(e) => onPin(e.target.value)}
            />
          </label>
          {roomCharge ? (
            <label className="grid gap-1 text-xs text-[var(--ink-mute)]">
              Room
              <input
                aria-label="Room number"
                className="h-10 w-full border border-[var(--line)] bg-[var(--paper)] px-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--pine)]"
                value={roomNo}
                onChange={(e) => onRoomNo(e.target.value)}
              />
            </label>
          ) : null}
          <label className={`grid gap-1 text-xs text-[var(--ink-mute)] ${roomCharge ? "" : "col-span-2"}`}>
            Journal
            <input
              aria-label="Journal number"
              className="h-10 w-full border border-[var(--line)] bg-[var(--paper)] px-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--pine)]"
              value={journal}
              onChange={(e) => onJournal(e.target.value)}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-[var(--line)] bg-[var(--paper-2)] p-2.5">
          {kotOn ? (
            <>
              <button type="button" className="hosp-btn hosp-btn-pine h-12" data-testid="hosp-fire" onClick={onFire}>
                [F6] Fire
              </button>
              <button
                type="button"
                className="hosp-btn hosp-btn-line h-12"
                data-testid="hosp-deliver"
                onClick={onDeliver}
              >
                [F7] Deliver
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="hosp-btn hosp-btn-saffron h-12"
            data-testid="hosp-tender"
            disabled={!canTender}
            onClick={onTenderCash}
          >
            [F10] Cash · Nu {money(due)}
          </button>
          <button
            type="button"
            className="hosp-btn hosp-btn-line h-12"
            data-testid="hosp-qr"
            disabled={!canTender}
            onClick={onTenderQr}
          >
            mBoB QR
          </button>
        </div>
      </div>
    </aside>
  );
}
