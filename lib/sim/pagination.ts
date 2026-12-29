// Paging through a list while it changes (CURRICULUM H9). A reader walks a list, newest first, page by page. Between two
// pages, new rows arrive at the top or rows that were already shown disappear. The walk is played on a real array.
//
//   - offset: "skip n rows, give me the next p". Counts rows, so every change above the reader shifts the pages.
//   - cursor on the time alone: "older than the last one I saw". Rows with exactly that time are skipped.
//   - cursor on time and id: the same with a tie-breaker, so the position is always unique.

export type Paging = "offset" | "cursor-time" | "cursor-time-id";

export interface WalkSpec {
  rows: number;
  page: number;
  /** Pages the reader asks for. */
  pages: number;
  /** New rows at the top between two pages. */
  arrivals?: number;
  /** Rows deleted between two pages, taken from those already shown. */
  deletions?: number;
  /** How many rows share one timestamp. */
  sameTime?: number;
}
export interface WalkResult {
  shown: number;
  /** Rows shown a second time. */
  repeated: number;
  /** Rows that were there all the time, lie above the reader's last row, and were never shown. */
  missed: number;
  /** Index entries read, the skipped ones included. */
  entriesRead: number;
}

export function walkPages(how: Paging, s: WalkSpec): WalkResult {
  const { rows, page, pages, arrivals = 0, deletions = 0, sameTime = 1 } = s;
  if (![rows, page, pages, sameTime].every((v) => Number.isInteger(v) && v > 0) || arrivals < 0 || deletions < 0) throw new RangeError("counts must be positive integers");
  // Highest id first. Rows with the same time are neighbours.
  let list = Array.from({ length: rows }, (_, i) => rows - 1 - i);
  const original = new Set(list), time = (id: number) => Math.floor(id / sameTime);
  const seen = new Set<number>();
  let newest = rows - 1, last: number | null = null, shown = 0, repeated = 0, entriesRead = 0;
  for (let n = 0; n < pages; n++) {
    let from = n * page;
    if (how !== "offset") {
      const at = last === null ? 0 : list.findIndex((id) => (how === "cursor-time" ? time(id) < time(last!) : id < last!));
      from = at < 0 ? list.length : at;
    }
    const got = list.slice(from, from + page);
    entriesRead += how === "offset" ? Math.min(list.length, from + page) : got.length;
    for (const id of got) {
      shown += 1;
      if (seen.has(id)) repeated += 1;
      seen.add(id);
    }
    if (got.length > 0) last = got[got.length - 1];
    if (n === pages - 1) break;
    list = [...Array.from({ length: arrivals }, (_, i) => newest + arrivals - i), ...list];
    newest += arrivals;
    // The newest of the rows that were shown.
    const gone = new Set(list.filter((id) => seen.has(id)).slice(0, deletions));
    list = list.filter((id) => !gone.has(id));
  }
  const missed = list.filter((id) => original.has(id) && !seen.has(id) && last !== null && id > last).length;
  return { shown, repeated, missed, entriesRead };
}

/** Index entries read for page `n` (the first page is 1), without changes in between. */
export const entriesForPage = (how: Paging, n: number, page: number) => (how === "offset" ? n * page : page);

/** Entries read to export a whole table, page by page. */
export function entriesForExport(how: Paging, rows: number, page: number): number {
  const full = Math.floor(rows / page), rest = rows - full * page;
  return how === "offset" ? (page * full * (full + 1)) / 2 + (rest > 0 ? rows : 0) : rows;
}
