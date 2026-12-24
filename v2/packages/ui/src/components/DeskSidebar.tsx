import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "../lib/cn.js";

export type DeskSidebarProps = {
  open: boolean;
  kicker?: string;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  onClose: () => void;
  closeDisabled?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
  width?: "md" | "lg";
};

/**
 * Full-height desk sidebar. Slides in from the right edge, from the top of the
 * viewport to the bottom. One component for product, purchase, bills, and expense.
 */
export function DeskSidebar({
  open,
  kicker,
  title,
  subtitle,
  badge,
  onClose,
  closeDisabled = false,
  children,
  footer,
  testId,
  width = "md",
}: DeskSidebarProps) {
  const selectLock = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || closeDisabled || selectLock.current) return;
      onClose();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, closeDisabled, onClose]);

  if (!open || typeof document === "undefined") return null;

  const requestClose = () => {
    if (closeDisabled || selectLock.current) return;
    onClose();
  };

  return createPortal(
    <div className="hos-desk-sidebar-root" data-desk-sidebar="">
      <button
        type="button"
        className="hos-desk-sidebar-scrim"
        aria-label="Close sidebar"
        onClick={requestClose}
      />
      <aside
        className={cn("hos-desk-sidebar", width === "lg" ? "hos-desk-sidebar-lg" : "hos-desk-sidebar-md")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        onPointerDownCapture={(e) => {
          const target = e.target;
          if (target instanceof HTMLSelectElement) selectLock.current = true;
        }}
        onFocusCapture={(e) => {
          if (e.target instanceof HTMLSelectElement) selectLock.current = true;
        }}
        onBlurCapture={(e) => {
          if (e.target instanceof HTMLSelectElement) {
            window.setTimeout(() => {
              selectLock.current = false;
            }, 0);
          }
        }}
      >
        <header className="hos-desk-sidebar-head">
          <div className="min-w-0">
            {kicker ? <p className="hos-desk-sidebar-kicker">{kicker}</p> : null}
            <div className="hos-desk-sidebar-title-row">
              <h2 className="hos-desk-sidebar-title">{title}</h2>
              {badge}
            </div>
            {subtitle ? <p className="hos-desk-sidebar-sub">{subtitle}</p> : null}
          </div>
          <button type="button" className="hos-desk-sidebar-close" disabled={closeDisabled} onClick={requestClose}>
            Close
          </button>
        </header>
        <div className="hos-desk-sidebar-body">{children}</div>
        {footer ? <footer className="hos-desk-sidebar-foot">{footer}</footer> : null}
      </aside>
    </div>,
    document.body,
  );
}
