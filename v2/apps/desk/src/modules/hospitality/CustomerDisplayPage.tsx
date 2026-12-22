/** Customer Pole Display (/pos/display) — exact port of C:\GitHub\POS\app\pos\display\page.tsx */
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { readDeskProperty } from "../../lib/desk-session";
import { isPolePayload, POLE_CHANNEL, poleReadLast, type PolePayload } from "../../lib/hospitality/pole";
import "../../styles/hospitality.css";

function formatNu(n: number) {
  return `Nu ${n.toLocaleString("en-BT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function CustomerDisplayPage() {
  const [pole, setPole] = useState<PolePayload | null>(null);
  const [qrSrc, setQrSrc] = useState("");
  const defaultShop = readDeskProperty()?.name || "Restaurant";

  useEffect(() => {
    const last = poleReadLast();
    if (last) setPole(last);
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(POLE_CHANNEL);
    ch.onmessage = (e) => {
      if (isPolePayload(e.data)) setPole(e.data);
    };
    return () => ch.close();
  }, []);

  useEffect(() => {
    if (!pole?.qr) {
      setQrSrc("");
      return;
    }
    void QRCode.toDataURL(pole.qr, { margin: 1, width: 320, errorCorrectionLevel: "M" }).then(setQrSrc);
  }, [pole?.qr]);

  const lines = pole?.lines ?? [];
  const paying = Boolean(pole?.qr && pole.payNu != null && !pole.thanks);
  const idle = !lines.length && !pole?.thanks;
  const shopName = pole?.shop?.trim() || defaultShop;

  return (
    <div
      data-testid="customer-display"
      className="hosp-scope flex min-h-screen flex-col bg-[var(--paper)] text-[var(--ink)]"
    >
      <header className="flex items-center justify-between gap-4 bg-[var(--pine)] px-6 py-4 text-[var(--paper)] md:px-10">
        <span className="text-3xl font-semibold tracking-tight md:text-4xl">{shopName}</span>
        <span className="text-xs uppercase tracking-[0.18em] text-[var(--paper)]/75">Customer Display</span>
      </header>

      {idle ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p data-testid="display-idle" className="text-5xl font-semibold tracking-tight text-[var(--pine)] md:text-7xl">
            {shopName}
          </p>
        </div>
      ) : pole?.thanks ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--ink-mute)]">Thank you</p>
          <p className="text-5xl font-semibold tracking-tight text-[var(--pine)] md:text-6xl">Paid</p>
          <p data-testid="display-paid-total" className="text-3xl font-semibold tabular-nums">
            {formatNu(pole.total)}
          </p>
          {pole.change ? (
            <p data-testid="display-change" className="text-lg text-[var(--ink-mute)]">
              Change {formatNu(pole.change)}
            </p>
          ) : null}
        </div>
      ) : paying ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center" data-testid="display-pay-qr">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--ink-mute)]">
            Scan to pay
          </p>
          <p
            data-testid="display-pay"
            className="mt-2 text-5xl font-semibold tabular-nums tracking-tight text-[var(--pine)] md:text-6xl"
          >
            {formatNu(pole?.payNu ?? 0)}
          </p>
          <p className="mt-2 text-sm text-[var(--ink-mute)]">
            Bill {formatNu(pole?.total ?? 0)}
            {(pole?.gst ?? 0) > 0 ? ` · GST ${formatNu(pole?.gst ?? 0)}` : ""}
          </p>
          {qrSrc ? (
            <img
              data-testid="display-qr"
              alt="SCAN & PAY"
              className="mt-6 h-64 w-64 max-w-full border border-[var(--line)] bg-white p-3 md:h-72 md:w-72"
              src={qrSrc}
            />
          ) : null}
        </div>
      ) : (
        <div className="grid flex-1 gap-6 p-6 md:p-10 lg:grid-cols-[1fr_minmax(16rem,22rem)]">
          <ul className="m-0 list-none p-0">
            {lines.map((line, i) => (
              <li
                key={`${line.name}-${i}`}
                className="flex items-baseline justify-between gap-6 border-b border-[var(--line)] py-3 text-lg"
              >
                <span>
                  {line.name}
                  <span className="text-[var(--ink-mute)]"> × {line.qty}</span>
                </span>
                <span className="tabular-nums">{formatNu(line.qty * line.rate)}</span>
              </li>
            ))}
          </ul>
          <aside className="flex flex-col justify-center bg-[var(--pine)] px-6 py-8 text-[var(--paper)]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--paper)]/70">Due</p>
            <p data-testid="display-total" className="mt-2 text-5xl font-semibold tabular-nums tracking-tight">
              {formatNu(pole?.total ?? 0)}
            </p>
            <p className="mt-2 text-sm text-[var(--paper)]/75">GST {formatNu(pole?.gst ?? 0)}</p>
          </aside>
        </div>
      )}

      <footer className="px-6 py-3 text-center text-[10px] font-medium uppercase tracking-[0.18em] text-[var(--ink-mute)]">
        Powered by Hotel OS
      </footer>
    </div>
  );
}
