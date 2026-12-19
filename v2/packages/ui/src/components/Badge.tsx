import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../lib/cn.js";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.01em]",
  {
    variants: {
      tone: {
        default:
          "border-transparent bg-[var(--hos-tile-1,#f7e5b2)] text-[var(--hos-accent-ink,#1f1603)]",
        vip: "border-transparent bg-[var(--hos-accent,#f2b01e)] text-[var(--hos-accent-ink,#1f1603)]",
        success:
          "border-transparent bg-[var(--hos-tile-2,#dce8da)] text-[var(--hos-emerald)]",
        danger:
          "border-transparent bg-[var(--hos-tile-4,#f3dccf)] text-[var(--hos-ruby)]",
        muted:
          "border-[var(--hos-line)] bg-[var(--hos-canvas-2)] text-[var(--hos-ink-2)]",
        teal: "border-transparent bg-[var(--hos-tile-3,#d9e5f3)] text-[var(--hos-teal)]",
      },
    },
    defaultVariants: { tone: "default" },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
