import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  canonicalNationality,
  flagForNationality,
  searchNationalityRecords,
  type NationalityRecord,
} from "../lib/nationalities";
import { useFrontOfficeStore } from "../lib/front-office-store";

type NationalityComboboxProps = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  "data-testid"?: string;
  autoFocus?: boolean;
  "aria-label"?: string;
};

type MenuBox = {
  host: HTMLElement;
  position: "absolute" | "fixed";
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
};

const MENU_GAP = 4;
const MENU_MIN_WIDTH = 260;
const MENU_PREF_HEIGHT = 280;

function menuHost(from: HTMLElement): HTMLElement {
  const checkIn = from.closest<HTMLElement>("[data-testid='check-in-guest-grid']");
  if (checkIn) return checkIn;
  if (from.closest(".hos-stay-sheet")) {
    const stayModals = document.getElementById("hos-stay-sheet-modals");
    if (stayModals) return stayModals;
    const sheet = from.closest<HTMLElement>(".hos-stay-sheet");
    if (sheet) return sheet;
  }
  return document.body;
}

function placeMenu(anchor: HTMLElement, host: HTMLElement): MenuBox {
  const rect = anchor.getBoundingClientRect();
  const hostRect =
    host === document.body
      ? { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight }
      : host.getBoundingClientRect();
  const spaceBelow = hostRect.top + hostRect.height - rect.bottom - MENU_GAP - 8;
  const spaceAbove = rect.top - hostRect.top - MENU_GAP - 8;
  const dropUp = spaceBelow < 200 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(160, Math.min(MENU_PREF_HEIGHT, dropUp ? spaceAbove : spaceBelow));
  const width = Math.min(
    Math.max(rect.width, MENU_MIN_WIDTH),
    Math.max(160, hostRect.width - 16),
  );
  let left = rect.left - hostRect.left;
  if (left + width > hostRect.width - 8) left = hostRect.width - 8 - width;
  if (left < 8) left = 8;
  if (dropUp) {
    return {
      host,
      position: host === document.body ? "fixed" : "absolute",
      bottom: hostRect.top + hostRect.height - rect.top + MENU_GAP,
      left,
      width,
      maxHeight,
    };
  }
  return {
    host,
    position: host === document.body ? "fixed" : "absolute",
    top: rect.bottom - hostRect.top + MENU_GAP,
    left,
    width,
    maxHeight,
  };
}

function holdStayHubOpen(): void {
  useFrontOfficeStore.setState((s) => ({
    stayHubDismissGuardUntil: Math.max(s.stayHubDismissGuardUntil, Date.now() + 800),
  }));
}

/**
 * Click-open nationality picker. The list portals into the surrounding
 * StayHub / check-in sheet so overflow on the guest table cannot clip it,
 * and picking a row cannot dismiss the parent sheet.
 */
export function NationalityCombobox({
  value,
  onChange,
  className,
  placeholder = "Click to pick · type to search",
  autoFocus,
  ...rest
}: NationalityComboboxProps) {
  const listId = useId();
  const searchId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState<MenuBox | null>(null);
  const blurTimer = useRef<number | null>(null);
  /* A pick is followed by the label's synthetic click re-focusing the input — don't reopen on it. */
  const suppressOpenUntil = useRef(0);
  const options = useMemo(() => searchNationalityRecords(query), [query]);
  const selectedFlag = value.trim() ? flagForNationality(value) : "";

  const isInside = (node: EventTarget | null) =>
    node instanceof Node &&
    Boolean(wrapRef.current?.contains(node) || listRef.current?.contains(node));

  useEffect(
    () => () => {
      if (blurTimer.current) window.clearTimeout(blurTimer.current);
    },
    [],
  );

  useLayoutEffect(() => {
    if (!open || !wrapRef.current) {
      setMenu(null);
      return;
    }
    const update = () => {
      if (!wrapRef.current) return;
      setMenu(placeMenu(wrapRef.current, menuHost(wrapRef.current)));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open, options]);

  const clearBlur = () => {
    if (blurTimer.current) {
      window.clearTimeout(blurTimer.current);
      blurTimer.current = null;
    }
  };

  const closeSoon = (related?: EventTarget | null) => {
    if (isInside(related ?? null)) return;
    clearBlur();
    blurTimer.current = window.setTimeout(() => {
      if (isInside(document.activeElement)) return;
      setOpen(false);
      setQuery("");
      const c = canonicalNationality(value);
      if (c !== value) onChange(c);
    }, 140);
  };

  const pick = (row: NationalityRecord) => {
    suppressOpenUntil.current = Date.now() + 300;
    holdStayHubOpen();
    onChange(row.nationality);
    setQuery("");
    setOpen(false);
  };

  const openList = (opts?: { focusSearch?: boolean; seedQuery?: string }) => {
    if (Date.now() < suppressOpenUntil.current) return;
    holdStayHubOpen();
    clearBlur();
    setOpen(true);
    if (opts?.seedQuery !== undefined) setQuery(opts.seedQuery);
    else if (!open) setQuery("");
    setActive(0);
    if (opts?.focusSearch) {
      window.requestAnimationFrame(() => searchRef.current?.focus());
    }
  };

  const onListKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      setQuery("");
      return;
    }
    if (options.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = options[active];
      if (row) pick(row);
    }
  };

  const menuStyle: CSSProperties | undefined = menu
    ? {
        position: menu.position,
        top: menu.top,
        bottom: menu.bottom,
        left: menu.left,
        width: menu.width,
        maxHeight: menu.maxHeight,
        zIndex: 90,
        pointerEvents: "auto",
      }
    : undefined;

  const list =
    open && menu
      ? createPortal(
          <div
            ref={listRef}
            data-vaul-no-drag
            data-testid="nationality-menu"
            className="overflow-hidden rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] shadow-lg"
            style={menuStyle}
            onPointerDown={(e) => {
              e.stopPropagation();
              holdStayHubOpen();
              clearBlur();
            }}
          >
            <div className="border-b border-[var(--hos-line)] p-1.5">
              <input
                ref={searchRef}
                id={searchId}
                type="search"
                value={query}
                placeholder="Search nationality, country, or code"
                aria-label="Search nationality"
                data-testid="nationality-search"
                autoComplete="off"
                className="hos-input !min-h-9 w-full !rounded-md !text-[13px]"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onFocus={clearBlur}
                onBlur={(e) => closeSoon(e.relatedTarget)}
                onKeyDown={onListKey}
              />
            </div>
            <ul
              id={listId}
              role="listbox"
              data-testid="nationality-list"
              className="m-0 list-none overflow-y-auto overscroll-contain py-1 text-[13px]"
              style={{ maxHeight: Math.max(96, menu.maxHeight - 52) }}
            >
              {options.length === 0 ? (
                <li className="px-2.5 py-2 text-[var(--hos-ink-3)]">
                  No match — keep typing or pick from the full list
                </li>
              ) : (
                options.map((row, i) => (
                  <li
                    key={row.iso2}
                    ref={(el) => {
                      optionRefs.current[i] = el;
                    }}
                    role="option"
                    aria-selected={i === active}
                    data-testid="nationality-option"
                    className={`flex cursor-pointer items-center gap-2 px-2.5 py-2 ${
                      i === active
                        ? "bg-[var(--hos-primary-container)] text-[var(--hos-primary-on-container)]"
                        : "text-[var(--hos-ink)]"
                    }`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      clearBlur();
                      pick(row);
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onMouseEnter={() => setActive(i)}
                  >
                    <span className="w-6 shrink-0 text-center text-[16px] leading-none" aria-hidden>
                      {flagForNationality(row.nationality)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{row.nationality}</span>
                    <span className="shrink-0 text-[11px] text-[var(--hos-ink-3)]">
                      {row.country} · {row.iso2}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </div>,
          menu.host,
        )
      : null;

  return (
    <div ref={wrapRef} className="relative" data-vaul-no-drag>
      <div className="relative">
        {selectedFlag ? (
          <span
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] leading-none"
          >
            {selectedFlag}
          </span>
        ) : null}
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={rest["aria-label"] ?? "Nationality"}
          autoComplete="off"
          autoFocus={autoFocus}
          data-testid={rest["data-testid"]}
          value={value}
          placeholder={placeholder}
          className={`w-full ${selectedFlag ? "!pl-9" : ""} pr-8 ${className ?? ""}`}
          onChange={(e) => {
            onChange(e.target.value);
            openList({ seedQuery: e.target.value });
          }}
          onFocus={() => openList()}
          onClick={() => openList()}
          onBlur={(e) => closeSoon(e.relatedTarget)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (open) {
                e.stopPropagation();
                setOpen(false);
                setQuery("");
              } else {
                (e.target as HTMLInputElement).blur();
              }
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              openList({ seedQuery: query || "" });
              return;
            }
            if (!open) return;
            onListKey(e);
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Open nationality list"
          className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--hos-ink-3)] hover:text-[var(--hos-ink)]"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            holdStayHubOpen();
            clearBlur();
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (open) {
              setOpen(false);
              setQuery("");
            } else {
              openList({ focusSearch: true });
            }
          }}
        >
          <span aria-hidden className="text-[11px] leading-none">
            {open ? "▴" : "▾"}
          </span>
        </button>
      </div>
      {list}
    </div>
  );
}
