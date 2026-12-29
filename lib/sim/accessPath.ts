// What a query has to read, with and without an index (CURRICULUM H5). Counts of pages and index entries; the times
// built on them assume that nothing is in memory and that pages are read one after another.

function positive(...values: number[]): void {
  if (!values.every((v) => Number.isFinite(v) && v > 0)) throw new RangeError("sizes must be positive");
}

/** Levels of a B-tree, root and leaves included, when every page holds `fanout` entries. */
export function btreeLevels(entries: number, fanout: number): number {
  positive(entries);
  if (!(fanout >= 2)) throw new RangeError("a page needs at least two entries");
  let levels = 1;
  for (let reach = fanout; reach < entries; reach *= fanout) levels += 1;
  return levels;
}

/** Expected number of different pages that hold `rows` rows, when each row lies on a random one of `pages` pages. */
export function pagesTouched(rows: number, pages: number): number {
  positive(pages);
  if (!(rows >= 0)) throw new RangeError("rows must not be negative");
  return pages === 1 ? Math.min(1, rows) : -pages * Math.expm1(rows * Math.log1p(-1 / pages));
}

export interface TableShape {
  rows: number;
  rowBytes: number;
  pageBytes: number;
  /** Index entries on one page. */
  fanout: number;
}
export interface DiskSpeed {
  /** Seconds to fetch one page from anywhere. */
  randomRead: number;
  /** Bytes per second when reading straight through. */
  scanRate: number;
}
export const tablePages = (t: TableShape) => Math.ceil(t.rows / Math.floor(t.pageBytes / t.rowBytes));

/** Seconds to read the whole table. */
export const scanSeconds = (t: TableShape, d: DiskSpeed) => (tablePages(t) * t.pageBytes) / d.scanRate;

/** Seconds to find `matches` rows through an index and fetch each page of the table that holds one. */
export function indexSeconds(t: TableShape, d: DiskSpeed, matches: number): number {
  const leaves = Math.max(1, Math.ceil(matches / t.fanout));
  return (btreeLevels(t.rows, t.fanout) - 1 + leaves + pagesTouched(matches, tablePages(t))) * d.randomRead;
}

/** Seconds when the index holds every column that the query needs, so the table is not visited. */
export function coveringSeconds(t: TableShape, d: DiskSpeed, matches: number): number {
  return (btreeLevels(t.rows, t.fanout) - 1 + Math.max(1, Math.ceil(matches / t.fanout))) * d.randomRead;
}

/** The most matching rows for which the index is still faster than reading the whole table. */
export function indexBreakEven(t: TableShape, d: DiskSpeed): number {
  const scan = scanSeconds(t, d);
  let lo = 0, hi = t.rows;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (indexSeconds(t, d, mid) <= scan) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Expected entries read from the newest backwards until `wanted` of the `matches` matching ones among `rows` are found. */
export function entriesUntilFound(rows: number, matches: number, wanted: number): number {
  positive(rows, matches, wanted);
  if (matches > rows) throw new RangeError("more matches than rows");
  return wanted > matches ? rows : (wanted * (rows + 1)) / (matches + 1);
}

export interface OrdersShape {
  rows: number;
  /** Orders of the customer in question, spread evenly over the time that the table covers. */
  perCustomer: number;
  /** Share of all orders that lie in the time range of the query. */
  recent: number;
}
export type OrdersQuery = "latest" | "customer-recent" | "all-recent";
export type OrdersIndex = "customer" | "created" | "customer-created" | "created-customer";

/** Expected index entries read: the newest `wanted` orders of a customer, a customer's recent ones, or everybody's recent ones. */
export function entriesRead(index: OrdersIndex, query: OrdersQuery, t: OrdersShape, wanted = 20): number {
  const byTime = index === "created" || index === "created-customer";
  if (query === "all-recent") return byTime ? t.rows * t.recent : t.rows;
  if (query === "customer-recent") return byTime ? t.rows * t.recent : index === "customer" ? t.perCustomer : t.perCustomer * t.recent;
  if (byTime) return entriesUntilFound(t.rows, t.perCustomer, wanted);
  return index === "customer" ? t.perCustomer : Math.min(wanted, t.perCustomer);
}
