import { motion, useReducedMotion } from "motion/react";
import { cn } from "../lib/cn.js";
import { InnoraLogo } from "./InnoraLogo.js";

export type InnoraLoaderProps = {
  /** Human-readable loading status shown beneath the Innora mark. */
  label?: string;
  /** Optional secondary hint for slower networks. */
  hint?: string;
  /** Full-viewport overlay vs inline route container. */
  fullScreen?: boolean;
  className?: string;
};

/**
 * Branded Innora loading screen — animated Sovereign "IN" monogram,
 * golden horizon shimmer, and calm progress bar. Zero jarring spinners.
 */
export function InnoraLoader({
  label = "Preparing workspace…",
  hint,
  fullScreen = false,
  className,
}: InnoraLoaderProps) {
  const reduce = useReducedMotion();

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center px-6 py-10 text-center select-none",
        fullScreen
          ? "fixed inset-0 z-[120] bg-[var(--hos-canvas,#f2f2f1)]"
          : "min-h-[46vh] w-full",
        className,
      )}
    >
      <motion.div
        initial={reduce ? false : { opacity: 0, scale: 0.94, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="relative flex flex-col items-center gap-4"
      >
        <div className="relative flex items-center justify-center">
          {!reduce ? (
            <motion.span
              aria-hidden
              animate={{ scale: [0.92, 1.12, 0.92], opacity: [0.3, 0.65, 0.3] }}
              transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
              className="pointer-events-none absolute -inset-4 rounded-full"
              style={{
                background:
                  "radial-gradient(circle, rgba(242,176,30,0.28) 0%, rgba(242,176,30,0.06) 55%, transparent 72%)",
              }}
            />
          ) : null}
          <InnoraLogo
            size="lg"
            variant="sovereign"
            animated={!reduce}
            showText
            layout="stacked"
            tagline="Sovereign Hospitality OS"
            interactive={false}
          />
        </div>

        {/* Sleek golden horizon progress bar */}
        <div className="relative h-1 w-44 overflow-hidden rounded-full bg-[var(--hos-line-2,rgba(24,24,22,0.12))]">
          {reduce ? (
            <div className="h-full w-2/3 rounded-full bg-[var(--hos-accent,#f2b01e)]" />
          ) : (
            <motion.div
              aria-hidden
              className="absolute inset-y-0 w-1/2 rounded-full"
              style={{
                background:
                  "linear-gradient(90deg, transparent 0%, var(--hos-accent,#f2b01e) 45%, var(--hos-accent-hi,#e6a20c) 80%, transparent 100%)",
              }}
              animate={{ x: ["-100%", "220%"] }}
              transition={{ duration: 1.35, repeat: Infinity, ease: "easeInOut" }}
            />
          )}
        </div>

        <div className="space-y-0.5">
          <p className="m-0 text-[13.5px] font-semibold tracking-tight text-[var(--hos-ink,#19191a)]">
            {label}
          </p>
          {hint ? (
            <p className="m-0 text-[11.5px] font-medium text-[var(--hos-ink-3,#5c5c58)]">
              {hint}
            </p>
          ) : null}
        </div>
      </motion.div>
    </div>
  );
}
