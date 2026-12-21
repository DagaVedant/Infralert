/** The API returns at most this many rows at a time (max_rows in supabase/config.toml). */
export const PAGE_ROWS = 1000;

/** Reads every row of a query, one page at a time. The query needs a fixed order. */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<T[]>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const next = await page(rows.length, rows.length + PAGE_ROWS - 1);
    rows.push(...next);
    if (next.length < PAGE_ROWS) return rows;
  }
}
