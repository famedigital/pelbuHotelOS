/**
 * Paginated command/fetch walker (adapted from GoKora paged-select.ts)
 * to avoid silent truncation on large registers (> 1,000 rows).
 */
export async function fetchAllPages<T>(
  fetchPage: (offset: number, limit: number) => Promise<ReadonlyArray<T>>,
  opts: { pageSize?: number; maxRows?: number } = {},
): Promise<T[]> {
  const pageSize = Math.max(1, Math.min(1000, opts.pageSize ?? 500));
  const maxRows = Math.max(pageSize, opts.maxRows ?? 25_000);
  const out: T[] = [];
  let offset = 0;

  while (out.length < maxRows) {
    const batch = await fetchPage(offset, pageSize);
    out.push(...batch);
    if (batch.length < pageSize) break;
    offset += batch.length;
  }

  return out;
}
