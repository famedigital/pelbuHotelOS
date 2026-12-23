import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ForwardedRef,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type Ref,
} from "react";
import { formatAgentPickerLabel } from "@hos-v2/domain";
import { filterPickerAgents, type PickerAgent } from "../lib/agent-picker";

export type AgentComboboxHandle = { focus: () => void };

type AgentComboboxProps<T extends PickerAgent> = {
  agents: readonly T[];
  /** Selected agent id ("" = none). */
  value: string;
  onPick: (agent: T | null) => void;
  /** Typed text → open the in-sheet add panel prefilled with it. */
  onAddNew: (text: string) => void;
  cardCodeById: Record<string, string>;
  className?: string;
  invalid?: boolean;
};

type Row<T> = { kind: "agent"; agent: T } | { kind: "add" };

/**
 * Type-to-search tour-operator picker. The list renders inline (absolute, inside the sheet)
 * so picking cannot dismiss the surrounding FastBook dialog/drawer on outside-click.
 */
function AgentComboboxInner<T extends PickerAgent>(
  { agents, value, onPick, onAddNew, cardCodeById, className, invalid }: AgentComboboxProps<T>,
  ref: ForwardedRef<AgentComboboxHandle>,
) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimer = useRef<number | null>(null);
  const selected = agents.find((a) => a.id === value) ?? null;
  const selectedLabel = selected ? formatAgentPickerLabel(selected) : "";
  const [text, setText] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);

  useEffect(() => {
    setText(selectedLabel);
  }, [selectedLabel]);

  useEffect(
    () => () => {
      if (blurTimer.current) window.clearTimeout(blurTimer.current);
    },
    [],
  );

  const query = text === selectedLabel ? "" : text;
  const rows = useMemo<Row<T>[]>(
    () => [...filterPickerAgents(agents, query).map((agent) => ({ kind: "agent" as const, agent })), { kind: "add" }],
    [agents, query],
  );

  const choose = (row: Row<T> | undefined) => {
    if (!row) return;
    setOpen(false);
    if (row.kind === "add") {
      onAddNew(query.trim());
      return;
    }
    onPick(row.agent);
    setText(formatAgentPickerLabel(row.agent));
  };

  return (
    <div className="relative" data-vaul-no-drag>
      <input
        ref={inputRef}
        role="combobox"
        aria-label="Tour operator"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        enterKeyHint="search"
        data-testid="fast-book-agent"
        value={text}
        placeholder="Type agency name…"
        className={`w-full ${className ?? ""} ${
          invalid
            ? "border-[var(--hos-ruby)] bg-[var(--hos-cell)]"
            : selected
              ? "border-[rgba(245,158,11,0.45)] bg-[rgba(245,158,11,0.08)]"
              : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
        }`}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
          if (selected) onPick(null);
        }}
        onFocus={(e) => {
          setOpen(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          blurTimer.current = window.setTimeout(() => {
            setOpen(false);
            if (selected) setText(selectedLabel);
          }, 120);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (open) {
              e.stopPropagation();
              setOpen(false);
            } else {
              e.currentTarget.blur();
            }
            return;
          }
          if (!open) {
            if (e.key === "ArrowDown") setOpen(true);
            return;
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => (i + 1) % rows.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => (i - 1 + rows.length) % rows.length);
          } else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            choose(rows[active]);
          }
        }}
      />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] py-1 text-[13px] shadow-lg"
        >
          {rows.map((row, i) => {
            const isActive = i === active;
            const tone = isActive
              ? "bg-[var(--hos-primary-container)] text-[var(--hos-primary-on-container)]"
              : "text-[var(--hos-ink)]";
            const swallowClick = (e: MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
            };
            const pointer = (e: PointerEvent) => {
              e.preventDefault();
              if (blurTimer.current) window.clearTimeout(blurTimer.current);
              choose(row);
            };
            if (row.kind === "add") {
              return (
                <li
                  key="__add"
                  role="option"
                  aria-selected={isActive}
                  data-testid="fast-book-agent-add"
                  className={`cursor-pointer border-t border-[var(--hos-line)] px-3 py-2.5 font-semibold ${tone}`}
                  onPointerDown={pointer}
                  onClick={swallowClick}
                  onMouseEnter={() => setActive(i)}
                >
                  + Add new agent{query.trim() ? ` “${query.trim()}”` : ""}
                </li>
              );
            }
            const code = cardCodeById[row.agent.rateCardId];
            return (
              <li
                key={row.agent.id}
                role="option"
                aria-selected={isActive}
                data-testid="fast-book-agent-option"
                className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 ${tone}`}
                onPointerDown={pointer}
                  onClick={swallowClick}
                onMouseEnter={() => setActive(i)}
              >
                <span className="truncate">{formatAgentPickerLabel(row.agent)}</span>
                {code ? (
                  <span className="shrink-0 rounded-md border border-[var(--hos-line)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--hos-ink-3)]">
                    {code}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export const AgentCombobox = forwardRef(AgentComboboxInner) as <T extends PickerAgent>(
  props: AgentComboboxProps<T> & { ref?: Ref<AgentComboboxHandle> },
) => ReactElement;
