import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "../lib/cn.js";
import { EmptyState } from "./EmptyState.js";

type DataTableProps<T> = {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  emptyTitle: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  onRowClick?: (row: T) => void;
  className?: string;
  getRowId?: (row: T) => string;
  /** Show a global search input above the table. */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Enable client-side sorting (default: true). */
  sortable?: boolean;
  /** Enable pagination with this page size (default: off / show all). */
  pageSize?: number;
  /** Optional custom mobile card renderer (< 768px). */
  renderMobileCard?: (row: T) => ReactNode;
};

export function DataTable<T>({
  data,
  columns,
  emptyTitle,
  emptyDescription,
  emptyAction,
  onRowClick,
  className,
  getRowId,
  searchable = false,
  searchPlaceholder = "Search…",
  sortable = true,
  pageSize,
  renderMobileCard,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      globalFilter,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    enableSorting: sortable,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: sortable ? getSortedRowModel() : undefined,
    getFilteredRowModel: searchable ? getFilteredRowModel() : undefined,
    getPaginationRowModel: pageSize ? getPaginationRowModel() : undefined,
    initialState: pageSize ? { pagination: { pageIndex: 0, pageSize } } : undefined,
    getRowId: getRowId ? (row) => getRowId(row) : undefined,
  });

  if (data.length === 0) {
    return (
      <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
    );
  }

  const rows = table.getRowModel().rows;
  const pageCount = table.getPageCount();
  const pageIndex = table.getState().pagination.pageIndex;

  return (
    <div className={cn("flex flex-col gap-2.5", className)}>
      {searchable ? (
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3 size-4 text-[var(--hos-ink-3)]"
            aria-hidden
          />
          <input
            type="search"
            value={globalFilter ?? ""}
            onChange={(e) => setGlobalFilter(e.target.value)}
            placeholder={searchPlaceholder}
            className="min-h-10 w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-2 pl-9 pr-3 text-sm text-[var(--hos-ink)] placeholder:text-[var(--hos-ink-3)] focus:border-[var(--hos-primary)] focus:outline-none sm:max-w-xs"
          />
        </div>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState
          title="No matching records"
          description="Try a different search term or clear your filter."
        />
      ) : (
        <>
          {/* Mobile stacked card view (< 768px) — zero horizontal scroll pain */}
          <div className="flex flex-col gap-2 md:hidden">
            {rows.map((row) => {
              const interactive = Boolean(onRowClick);
              return (
                <div
                  key={row.id}
                  role={interactive ? "button" : undefined}
                  tabIndex={interactive ? 0 : undefined}
                  onClick={() => onRowClick?.(row.original)}
                  onKeyDown={(e) => {
                    if (!interactive) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onRowClick?.(row.original);
                    }
                  }}
                  className={cn(
                    "rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 text-left transition-colors",
                    interactive && "cursor-pointer active:bg-[var(--hos-line)]/30",
                  )}
                >
                  {renderMobileCard ? (
                    renderMobileCard(row.original)
                  ) : (
                    <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
                      {row.getVisibleCells().map((cell, idx) => {
                        const headerDef = cell.column.columnDef.header;
                        const label = typeof headerDef === "string" ? headerDef : cell.column.id;
                        return (
                          <div
                            key={cell.id}
                            className={cn("min-w-0", idx === 0 && "col-span-2 border-b border-[var(--hos-line)]/60 pb-1.5")}
                          >
                            {idx > 0 ? (
                              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
                                {label}
                              </dt>
                            ) : null}
                            <dd
                              className={cn(
                                "m-0 truncate text-[var(--hos-ink)]",
                                idx === 0 ? "text-[14px] font-semibold" : "font-medium",
                              )}
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop / Tablet sortable table (>= 768px) */}
          <div className="hos-table-shell hos-data-plane hos-scrollbar-slim hidden md:block">
            <table className="hos-data">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((h) => {
                      const canSort = sortable && h.column.getCanSort();
                      const sorted = h.column.getIsSorted();
                      return (
                        <th key={h.id}>
                          {h.isPlaceholder ? null : canSort ? (
                            <button
                              type="button"
                              onClick={h.column.getToggleSortingHandler()}
                              className="inline-flex items-center gap-1 font-inherit text-inherit hover:text-[var(--hos-ink)]"
                            >
                              {flexRender(h.column.columnDef.header, h.getContext())}
                              {sorted === "asc" ? (
                                <ArrowUp className="size-3 opacity-80" aria-hidden />
                              ) : sorted === "desc" ? (
                                <ArrowDown className="size-3 opacity-80" aria-hidden />
                              ) : (
                                <ArrowUpDown className="size-3 opacity-35" aria-hidden />
                              )}
                            </button>
                          ) : (
                            flexRender(h.column.columnDef.header, h.getContext())
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    role={onRowClick ? "button" : undefined}
                    tabIndex={onRowClick ? 0 : undefined}
                    data-clickable={onRowClick ? "true" : undefined}
                    onClick={() => onRowClick?.(row.original)}
                    onKeyDown={(e) => {
                      if (!onRowClick) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onRowClick(row.original);
                      }
                    }}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pageSize && pageCount > 1 ? (
            <div className="flex items-center justify-between gap-2 pt-1 text-[12px] text-[var(--hos-ink-3)]">
              <span className="tabular-nums">
                Page {pageIndex + 1} of {pageCount} · {table.getFilteredRowModel().rows.length} rows
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!table.getCanPreviousPage()}
                  onClick={() => table.previousPage()}
                  aria-label="Previous page"
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink)] disabled:opacity-40"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  disabled={!table.getCanNextPage()}
                  onClick={() => table.nextPage()}
                  aria-label="Next page"
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink)] disabled:opacity-40"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
