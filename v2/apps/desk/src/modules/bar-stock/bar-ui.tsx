import { Minus, Plus, X } from "lucide-react";
import { useId } from "react";

/**
 * 3D-shaded glass bottle gauge showing exact liquid level left (amber/gold/emerald/ruby).
 * Lightweight, opaque vector shading with specular highlight + meniscus so it stays 60fps on bar tablets.
 */
export function Bottle3DGauge({
  pct,
  color = "amber",
  size = "sm",
  label,
}: {
  pct: number; // 0..100
  color?: "amber" | "gold" | "emerald" | "ruby" | "clear";
  size?: "sm" | "lg";
  label?: string;
}) {
  const id = useId();
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const fillTop = 61 - (clamped / 100) * 40;
  const palette = {
    amber: { top: "#f59e0b", mid: "#b45309", bot: "#78350f", meniscus: "#fde68a" },
    gold: { top: "#fbbf24", mid: "#d97706", bot: "#92400e", meniscus: "#fef3c7" },
    emerald: { top: "#34d399", mid: "#059669", bot: "#064e3b", meniscus: "#a7f3d0" },
    ruby: { top: "#fb7185", mid: "#e11d48", bot: "#881337", meniscus: "#fecdd3" },
    clear: { top: "#7dd3fc", mid: "#0284c7", bot: "#0c4a6e", meniscus: "#e0f2fe" },
  }[color];

  const cls = size === "lg" ? "h-40 w-[4.5rem] shrink-0" : "h-11 w-5 shrink-0";

  return (
    <div className="inline-flex flex-col items-center gap-1" aria-label={label ?? `${Math.round(clamped)}% full`}>
      <svg viewBox="0 0 36 68" className={cls} aria-hidden>
        <defs>
          <clipPath id={`${id}-body`}>
            <path d="M13 5h10v11c0 3 9 6 9 13v31a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V29c0-7 9-10 9-13z" />
          </clipPath>
          <linearGradient id={`${id}-liq`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={palette.bot} />
            <stop offset="35%" stopColor={palette.top} />
            <stop offset="68%" stopColor={palette.mid} />
            <stop offset="100%" stopColor={palette.bot} />
          </linearGradient>
          <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.34" />
            <stop offset="22%" stopColor="#ffffff" stopOpacity="0.06" />
            <stop offset="78%" stopColor="#0f172a" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.22" />
          </linearGradient>
        </defs>
        {/* Neck cap */}
        <rect x="12" y="1" width="12" height="5" rx="1.5" fill="#1e293b" />
        {/* Glass shell */}
        <g clipPath={`url(#${id}-body)`}>
          <rect x="0" y="0" width="36" height="68" fill="rgba(148,163,184,0.18)" />
          {/* Liquid fill */}
          {clamped > 0 ? (
            <>
              <rect x="0" y={fillTop} width="36" height={68 - fillTop} fill={`url(#${id}-liq)`} />
              <ellipse cx="18" cy={fillTop} rx="14" ry="2.2" fill={palette.meniscus} opacity="0.88" />
            </>
          ) : null}
          {/* Glass cylindrical sheen */}
          <rect x="0" y="0" width="36" height="68" fill={`url(#${id}-glass)`} />
          {/* Specular vertical highlight */}
          <rect x="7.5" y="26" width="2.8" height="33" rx="1.4" fill="#ffffff" opacity="0.36" />
          {/* Measurement ticks */}
          {[31, 41, 51].map((y) => (
            <line key={y} x1="25" y1={y} x2="31" y2={y} stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1" />
          ))}
        </g>
        {/* Crisp outer rim */}
        <path
          d="M13 5h10v11c0 3 9 6 9 13v31a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V29c0-7 9-10 9-13z"
          fill="none"
          stroke="var(--hos-ink-2)"
          strokeWidth="1.4"
          opacity="0.7"
        />
      </svg>
      {size === "lg" ? (
        <span className="font-mono text-xs font-bold tabular-nums text-[var(--hos-ink)]">
          {Math.round(clamped)}% full
        </span>
      ) : null}
    </div>
  );
}

/**
 * Partender-style open bottle: drag the level in tenths. 1 = a splash left, 9 = nearly full.
 * Opaque fill (no blur) so it stays readable on bar tablets.
 */
export function TenthsBottle({
  value,
  onChange,
  onRemove,
  label,
  testId,
}: {
  value: number;
  onChange: (tenths: number) => void;
  onRemove: () => void;
  label: string;
  testId?: string;
}) {
  const id = useId();
  const pct = Math.max(0, Math.min(9, value)) * 10;
  return (
    <div
      className="flex items-center gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5"
      data-testid={testId}
    >
      <svg viewBox="0 0 28 64" className="h-14 w-7 shrink-0" aria-hidden>
        <defs>
          <clipPath id={`${id}-clip`}>
            <path d="M11 2h6v12c0 3 6 6 6 12v34a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V26c0-6 6-9 6-12z" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id}-clip)`}>
          <rect x="0" y="0" width="28" height="64" fill="var(--hos-canvas-2)" />
          <rect x="0" y={62 - (pct / 100) * 48} width="28" height={(pct / 100) * 48 + 2} fill="var(--hos-brass)" />
        </g>
        <path
          d="M11 2h6v12c0 3 6 6 6 12v34a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V26c0-6 6-9 6-12z"
          fill="none"
          stroke="var(--hos-ink-2)"
          strokeWidth="1.5"
        />
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label htmlFor={id} className="text-[11px] font-semibold text-[var(--hos-ink-2)]">
          {label} · <span className="hos-num">{value}/10</span>
        </label>
        <input
          id={id}
          type="range"
          min={1}
          max={9}
          step={1}
          value={Math.max(1, value)}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-8 w-full accent-[var(--hos-brass)]"
          aria-valuetext={`${value} tenths`}
        />
      </div>
      <button
        type="button"
        onClick={onRemove}
        className="grid size-9 place-items-center rounded-lg text-[var(--hos-ink-3)] hover:bg-[var(--hos-canvas-2)] hover:text-[var(--hos-ruby)]"
        aria-label={`Remove ${label}`}
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** Big-target stepper for tablets — raw integers only. */
export function Stepper({
  label,
  value,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  testId?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--hos-ink-3)]">{label}</span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className="grid size-11 place-items-center rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink)] disabled:opacity-40"
          onClick={() => onChange(Math.max(0, value - 1))}
          disabled={value <= 0}
          aria-label={`Less ${label}`}
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <input
          inputMode="numeric"
          value={String(value)}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, 5);
            onChange(digits === "" ? 0 : Number(digits));
          }}
          onFocus={(e) => e.currentTarget.select()}
          className="hos-num h-11 w-16 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] text-center text-lg font-bold text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)]"
          aria-label={label}
          data-testid={testId}
        />
        <button
          type="button"
          className="grid size-11 place-items-center rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink)]"
          onClick={() => onChange(value + 1)}
          aria-label={`More ${label}`}
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** Digits-only PIN box (never echoed, never stored). */
export function PinField({
  label,
  value,
  onChange,
  testId,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (pin: string) => void;
  testId?: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--hos-ink-2)]">
      {label}
      <input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 8))}
        className="hos-num h-11 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-3 text-lg tracking-[0.3em] text-[var(--hos-ink)] outline-none focus:border-[var(--hos-primary)]"
        data-testid={testId}
      />
    </label>
  );
}

export function thimphuToday(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Thimphu" });
}

export function shortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    timeZone: "Asia/Thimphu",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
