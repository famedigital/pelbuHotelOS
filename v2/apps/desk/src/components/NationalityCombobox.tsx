import { useEffect, useId, useMemo, useRef, useState } from "react";
import { canonicalNationality, searchNationalities } from "../lib/nationalities";

type NationalityComboboxProps = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  "data-testid"?: string;
  autoFocus?: boolean;
};

/**
 * Type-to-search nationality picker. The list renders inline (absolute, inside the parent)
 * rather than as a native popup, so it cannot close a surrounding sheet on outside-click.
 */
export function NationalityCombobox({
  value,
  onChange,
  className,
  placeholder = "Type to search · e.g. Bhutanese",
  autoFocus,
  ...rest
}: NationalityComboboxProps) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const blurTimer = useRef<number | null>(null);
  /* A pick is followed by the label's synthetic click re-focusing the input — don't reopen on it. */
  const suppressOpenUntil = useRef(0);
  const options = useMemo(() => searchNationalities(value, 8), [value]);

  useEffect(
    () => () => {
      if (blurTimer.current) window.clearTimeout(blurTimer.current);
    },
    [],
  );

  const pick = (n: string) => {
    suppressOpenUntil.current = Date.now() + 300;
    onChange(n);
    setOpen(false);
  };
  const openList = () => {
    if (Date.now() < suppressOpenUntil.current) return;
    setOpen(true);
  };

  return (
    <div className="relative" data-vaul-no-drag>
      <input
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        autoFocus={autoFocus}
        data-testid={rest["data-testid"]}
        value={value}
        placeholder={placeholder}
        className={`w-full ${className ?? ""}`}
        onChange={(e) => {
          onChange(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={openList}
        onClick={openList}
        onBlur={() => {
          blurTimer.current = window.setTimeout(() => {
            setOpen(false);
            const c = canonicalNationality(value);
            if (c !== value) onChange(c);
          }, 120);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (open) {
              e.stopPropagation();
              setOpen(false);
            } else {
              (e.target as HTMLInputElement).blur();
            }
            return;
          }
          if (!open || options.length === 0) {
            if (e.key === "ArrowDown") setOpen(true);
            return;
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => (i + 1) % options.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => (i - 1 + options.length) % options.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(options[active] ?? value);
          }
        }}
      />
      {open && options.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-auto rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-1 text-[13px] shadow-lg"
        >
          {options.map((n, i) => (
            <li
              key={n}
              role="option"
              aria-selected={i === active}
              data-testid="nationality-option"
              className={`cursor-pointer px-2.5 py-2 ${
                i === active
                  ? "bg-[var(--hos-primary-container)] text-[var(--hos-primary-on-container)]"
                  : "text-[var(--hos-ink)]"
              }`}
              onPointerDown={(e) => {
                e.preventDefault();
                if (blurTimer.current) window.clearTimeout(blurTimer.current);
                pick(n);
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onMouseEnter={() => setActive(i)}
            >
              {n}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
