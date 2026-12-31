// Keeping customers apart (CURRICULUM H12). Two customers, A and B, each own one order. Their requests go one after another
// through one pooled connection and one cache. `exploreTenants` tries every sequence of up to three requests under a design
// and one mistake in the program, and returns a shortest one in which somebody sees the order of somebody else.

export type Tenant = "A" | "B";
/**
 * - filter: shared tables, and every query names the customer in its WHERE clause.
 * - policy-session: the query also names it, and a policy in the database (row-level security) compares each row with a
 *   setting of the connection. The setting stays until somebody changes it.
 * - policy-transaction: the same, but the setting ends with the transaction. Without a setting, the policy shows no rows.
 * - database: a database per customer. The program must choose one before it can ask anything.
 */
export type TenantDesign = "filter" | "policy-session" | "policy-transaction" | "database";
/**
 * - no-filter: one query lacks its WHERE clause on the customer.
 * - no-tenant: one code path does not know the customer at all, so it neither filters nor sets nor chooses.
 * - cache-key: the cache is asked by order number alone.
 */
export type TenantMistake = "none" | "no-filter" | "no-tenant" | "cache-key";

export interface TenantRequest {
  by: Tenant;
  /** The owner of the order whose number is asked for. */
  order: Tenant;
  /** Whether this request takes the code path with the mistake. */
  faulty: boolean;
}
export interface TenantStep {
  request: TenantRequest;
  from: "cache" | "database" | "refused";
  /** The owner of the order that was shown, if any. */
  shown?: Tenant;
  /** Afterwards: the customer that the connection is set to, and what the cache holds. */
  setting?: Tenant;
  cached: string[];
}

function play(design: TenantDesign, mistake: TenantMistake, requests: readonly TenantRequest[]): TenantStep[] {
  let setting: Tenant | undefined;
  const cache = new Map<string, Tenant>();
  return requests.map((request) => {
    const { by, order } = request, wrong = request.faulty ? mistake : "none";
    const key = wrong === "cache-key" ? `order ${order}` : `${by}: order ${order}`;
    const end = (from: TenantStep["from"], shown?: Tenant): TenantStep => ({ request, from, shown, setting, cached: [...cache.keys()] });
    // A path that does not know the customer cannot build the key either, so it goes past the cache.
    const hit = wrong === "no-tenant" ? undefined : cache.get(key);
    if (hit) return end("cache", hit);
    if (design === "database" && wrong === "no-tenant") return end("refused");
    const policy = design === "policy-session" || design === "policy-transaction";
    if (policy && wrong !== "no-tenant") setting = by;
    const visible = (owner: Tenant) =>
      (wrong === "no-filter" || wrong === "no-tenant" || owner === by) && (!policy || owner === setting) && (design !== "database" || owner === by);
    const row = visible(order) ? order : undefined;
    if (design === "policy-transaction") setting = undefined;
    if (row && wrong !== "no-tenant") cache.set(key, row);
    return end("database", row);
  });
}

export interface TenantResult {
  runs: number;
  /** A shortest run in which a customer sees the other one's order. */
  leak?: TenantStep[];
}

export function exploreTenants(design: TenantDesign, mistake: TenantMistake, most = 3): TenantResult {
  const all = (["A", "B"] as const).flatMap((by) => (["A", "B"] as const).flatMap((order) => (mistake === "none" ? [false] : [false, true]).map((faulty): TenantRequest => ({ by, order, faulty }))));
  let runs = 0, level: TenantRequest[][] = [[]];
  for (let n = 1; n <= most; n++) {
    level = level.flatMap((r) => all.map((q) => [...r, q]));
    for (const requests of level) {
      runs += 1;
      const steps = play(design, mistake, requests);
      if (steps.some((s) => s.shown && s.shown !== s.request.by)) return { runs, leak: steps };
    }
  }
  return { runs };
}
