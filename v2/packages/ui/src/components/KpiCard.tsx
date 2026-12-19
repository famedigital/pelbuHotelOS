import { motion, useReducedMotion } from "motion/react";
import { cn } from "../lib/cn.js";
import { springPress, springSoft } from "../motion/presets.js";
import { Odometer } from "./Odometer.js";

type KpiCardProps = {
  label: string;
  value: string | number;
  delta?: string;
  sparkline?: number[];
  className?: string;
  glow?: "emerald" | "gold" | "sapphire" | "brass" | "booked";
  /** Optional Levena pastel tile tint (1: amber, 2: sage, 3: sky, 4: peach) */
  tile?: 1 | 2 | 3 | 4;
};

function MiniSpark({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = Math.max(max - min, 1);
  const w = 64;
  const h = 20;
  const d = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * w;
      const y = h - ((p - min) / span) * h;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="opacity-85">
      <path
        d={d}
        fill="none"
        stroke="var(--hos-accent-text, var(--hos-primary))"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

const TILE_BG: Record<1 | 2 | 3 | 4, string> = {
  1: "bg-[var(--hos-tile-1)]",
  2: "bg-[var(--hos-tile-2)]",
  3: "bg-[var(--hos-tile-3)]",
  4: "bg-[var(--hos-tile-4)]",
};

export function KpiCard({ label, value, delta, sparkline, className, tile }: KpiCardProps) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: reduce ? 0 : 8, scale: reduce ? 1 : 0.98 },
        show: { opacity: 1, y: 0, scale: 1, transition: springSoft },
      }}
      whileHover={reduce ? undefined : { y: -2, transition: springSoft }}
      whileTap={reduce ? undefined : { scale: 0.985, transition: springPress }}
    >
      <div
        className={cn(
          "flex min-h-[76px] flex-col justify-center gap-0.5 rounded-[18px] border border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 py-3 shadow-[var(--hos-card-shadow)] transition-shadow hover:shadow-[var(--hos-elevated-shadow)]",
          tile ? TILE_BG[tile] : null,
          className,
        )}
      >
        <div className="truncate text-[12px] font-medium text-[var(--hos-ink-2)]">{label}</div>
        <div className="flex items-end justify-between gap-2">
          <Odometer
            value={value}
            className="text-[22px] font-semibold tabular-nums tracking-[-0.01em] text-[var(--hos-ink)]"
          />
          {sparkline ? <MiniSpark points={sparkline} /> : null}
        </div>
        {delta ? (
          <div className="truncate text-[11px] font-semibold tabular-nums text-[var(--hos-accent-text,var(--hos-primary))]">
            {delta}
          </div>
        ) : null}
      </div>
    </motion.div>
  );
}
