import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { cn } from "../lib/cn.js";

export type SheetTabItem<T extends string = string> = {
  id: T;
  label: string;
  count?: number;
};

export type SheetMenuItem = {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
};

export function SheetFrame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("hos-sheet-frame flex h-full min-h-0 w-full min-w-0 flex-col", className)}>
      {children}
    </div>
  );
}

export function SheetRibbon({
  title,
  tabs,
  tab,
  onTab,
  find,
  totals,
  chips,
  primary,
  more,
  className,
}: {
  title: string;
  tabs?: ReadonlyArray<SheetTabItem>;
  tab?: string;
  onTab?: (id: string) => void;
  find?: ReactNode;
  totals?: ReactNode;
  chips?: ReactNode;
  primary?: ReactNode;
  more?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("hos-sheet-ribbon shrink-0", className)}>
      <div className="hos-sheet-ribbon-row">
        <strong className="hos-sheet-title">{title}</strong>
        {tabs && tabs.length > 0 ? (
          <div className="hos-sheet-tabs" role="tablist" aria-label={`${title} views`}>
            {tabs.map((item) => {
              const active = item.id === tab;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="hos-sheet-tab"
                  data-active={active ? "true" : "false"}
                  onClick={() => onTab?.(item.id)}
                >
                  {item.label}
                  {item.count != null ? <span className="hos-sheet-tab-count">{item.count}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="hos-sheet-ribbon-actions">
          {more}
          {primary}
        </div>
      </div>
      {find || totals || chips ? (
        <div className="hos-sheet-find">
          {find}
          {chips}
          {totals ? <div className="hos-sheet-totals">{totals}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

export function SheetMoreMenu({
  label = "More",
  items,
}: {
  label?: string;
  items: SheetMenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className="hos-sheet-more"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
        <ChevronDown className="size-3.5" strokeWidth={2} aria-hidden />
      </button>
      {open ? (
        <div id={menuId} role="menu" className="hos-sheet-menu hos-sheet-menu-anchor">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className="hos-sheet-menu-item"
              data-danger={item.danger ? "true" : undefined}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function SheetGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("hos-sheet-grid min-h-0 min-w-0 flex-1", className)}>{children}</div>;
}

export function SheetContextMenu({
  open,
  x,
  y,
  items,
  onClose,
}: {
  open: boolean;
  x: number;
  y: number;
  items: SheetMenuItem[];
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus();
  }, [open]);

  if (!open || items.length === 0) return null;

  const left = Math.min(x, window.innerWidth - 220);
  const top = Math.min(y, window.innerHeight - 16 - items.length * 36);
  const style: CSSProperties = { left, top };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      className="hos-sheet-menu hos-sheet-menu-float"
      style={style}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          className="hos-sheet-menu-item"
          data-danger={item.danger ? "true" : undefined}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}

export function useSheetContextMenu() {
  const [state, setState] = useState<{ x: number; y: number; items: SheetMenuItem[] } | null>(null);

  const close = useCallback(() => setState(null), []);

  const openAt = useCallback((e: ReactMouseEvent | ReactKeyboardEvent, items: SheetMenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    if ("clientX" in e) {
      setState({ x: e.clientX, y: e.clientY, items });
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setState({ x: rect.left + 12, y: rect.bottom, items });
  }, []);

  return { menu: state, openAt, close };
}

export async function copySheetText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch (err) {
    console.error("[sheet] copy failed", err);
    return false;
  }
}

export function compactStayDates(checkIn: string, checkOut: string): string {
  const start = parseIsoDay(checkIn);
  const end = parseIsoDay(checkOut);
  if (!start || !end) return `${checkIn} → ${checkOut}`;
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const startLabel = start.toLocaleDateString("en-GB", { day: "numeric", month: sameMonth ? undefined : "short" });
  const endLabel = end.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return `${startLabel}–${endLabel}`;
}

function parseIsoDay(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
