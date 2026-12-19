/** Confirm before ending hotel / portal / staff session. */
import { useEffect, useId } from "react";
import { LogOut } from "lucide-react";
import { Button, cn } from "@hos-v2/ui";
import {
  sessionEndCopy,
  type SessionEndKind,
} from "../lib/end-session";

type Props = {
  open: boolean;
  kind: SessionEndKind;
  onCancel: () => void;
  onConfirm: () => void;
};

export function SessionEndDialog({ open, kind, onCancel, onConfirm }: Props) {
  const titleId = useId();
  const copy = sessionEndCopy(kind);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[400] flex items-end justify-center p-3 sm:items-center sm:p-6"
      role="presentation"
    >
      <button
        type="button"
        aria-label="Dismiss"
        className="absolute inset-0 bg-[rgba(8,10,14,0.55)] backdrop-blur-[2px]"
        onClick={onCancel}
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "hos-surface-glass relative z-[1] w-full max-w-md overflow-hidden rounded-2xl border border-[var(--hos-line)]",
          "p-4 shadow-[0_28px_80px_-36px_rgba(15,23,42,0.55)] sm:p-5",
          "pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5",
        )}
        data-testid="session-end-dialog"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--hos-ruby)_14%,transparent)] text-[var(--hos-ruby)]">
            <LogOut className="size-5" strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className="m-0 text-[1.05rem] font-extrabold tracking-tight text-[var(--hos-ink)]"
            >
              {copy.title}
            </h2>
            <p className="m-0 mt-1.5 text-[13px] leading-relaxed text-[var(--hos-ink-2)]">
              {copy.body}
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            className="!min-h-11 !rounded-xl sm:!min-h-10"
            onClick={onCancel}
          >
            Stay signed in
          </Button>
          <Button
            type="button"
            autoFocus
            className="hos-btn-ink !min-h-11 !rounded-xl sm:!min-h-10"
            data-testid="session-end-confirm"
            onClick={onConfirm}
          >
            {copy.confirm}
          </Button>
        </div>
      </div>
    </div>
  );
}
