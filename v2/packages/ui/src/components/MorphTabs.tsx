import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.js";
import { springLayout } from "../motion/presets.js";

export type MorphTabItem<T extends string = string> = {
  id: T;
  label: ReactNode;
  count?: number;
};

type MorphTabsProps<T extends string> = {
  items: MorphTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Shared spring glow id — default Neo-Spatial activeTabGlow */
  glowId?: string;
  className?: string;
  size?: "sm" | "md";
};

const SPRING = springLayout;

export function MorphTabs<T extends string>({
  items,
  value,
  onChange,
  glowId = "activeTabGlow",
  className,
  size = "sm",
}: MorphTabsProps<T>) {
  const reduce = useReducedMotion();

  return (
    <div
      role="tablist"
      className={cn(
        "levena-seg-track relative inline-flex flex-wrap items-center gap-1 p-1",
        className,
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <motion.button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            whileTap={reduce ? undefined : { scale: 0.98 }}
            transition={SPRING}
            className={cn(
              "relative rounded-[9px] font-semibold transition-colors",
              size === "sm" ? "px-3 py-1.5 text-[12px]" : "px-3.5 py-2 text-[13px]",
              !active && "hover:text-[var(--hos-ink)]",
            )}
          >
            {active ? (
              <motion.span
                layoutId={glowId}
                className="levena-seg-thumb absolute inset-0"
                transition={reduce ? { duration: 0 } : SPRING}
              />
            ) : null}
            <span
              className={cn(
                "relative z-10 inline-flex items-center gap-1.5",
                active ? "text-[var(--hos-ink)]" : "text-[var(--hos-ink-3)]",
              )}
            >
              {item.label}
              {item.count != null ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                    active
                      ? "bg-[var(--hos-accent)] text-[var(--hos-accent-ink,#1f1603)]"
                      : "bg-[var(--hos-solid-2,var(--hos-canvas-2))] text-[var(--hos-ink-2)]",
                  )}
                >
                  {item.count}
                </span>
              ) : null}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
