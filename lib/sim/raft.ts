// The safety of a replicated log, checked exhaustively (CURRICULUM H10): every order of elections, client orders and
// copies on three nodes, for Raft and for three designs that each leave out one of its rules.
//
// The model:
//   - A node keeps a term and a log on disk. An entry carries the term in which a leader took it.
//   - An election is one step: a node asks a set of nodes that makes a majority with it, in a term higher than any of
//     them has seen. Every one of them moves to that term. A node that was leader and stands again has restarted.
//   - A leader that has been replaced does not know it, and carries on until it meets a node with a higher term.
//   - A leader copies its whole log to one follower in one step, and the answer arrives at once.
//   - "Confirmed" means that a leader has told a client so. A confirmed entry is lost when a later leader starts
//     without it, because that leader's log replaces all others.
//   - A node that is down is a node that takes no step, so crashes and cut networks need no steps of their own.
// Not modelled: messages that arrive late or twice, changes of the member list, snapshots, nodes that lie.

export type LogProtocol =
  /** The leader confirms as soon as it has the entry itself. */
  | "leader-only"
  /** A majority must have the entry, but nodes vote for anyone who asks. */
  | "any-vote"
  /** The same, and nodes vote only for a log at least as new as theirs. Entries of earlier terms are confirmed by counting copies. */
  | "count-old"
  /** Raft: the same, but only an entry of the leader's own term is confirmed by counting; the ones before it follow. */
  | "raft";

export interface LogEntry {
  term: number;
  order: string;
}

export interface RaftNode {
  term: number;
  log: LogEntry[];
  /** Copies known to the leader, per node; null when the node is no leader. */
  match: number[] | null;
}

export interface RaftEvent {
  actor: string;
  text: string;
  nodes: RaftNode[];
  confirmed: string[];
}

export interface RaftReport {
  /** Different situations that can come up. */
  states: number;
  /** Those in which a new leader lacks a confirmed entry. */
  losing: number;
  /** A shortest run to a loss. */
  witness: RaftEvent[] | null;
}

interface World {
  nodes: RaftNode[];
  confirmed: LogEntry[];
}

export const RAFT_NODES = ["A", "B", "C"] as const;
const ORDERS = ["x", "y", "z"];
const N = RAFT_NODES.length, MAJORITY = 2;

const lastTerm = (log: readonly LogEntry[]) => (log.length ? log[log.length - 1].term : 0);
/** Raft's comparison: the later last term wins, then the longer log. */
export const atLeastAsNew = (a: readonly LogEntry[], b: readonly LogEntry[]) => lastTerm(a) > lastTerm(b) || (lastTerm(a) === lastTerm(b) && a.length >= b.length);
const has = (log: readonly LogEntry[], e: LogEntry) => log.some((x) => x.order === e.order && x.term === e.term);
export const printLog = (log: readonly LogEntry[]) => (log.length ? log.map((e) => `${e.order} (term ${e.term})`).join(", ") : "empty");

/** Entries that a leader may newly confirm, given what it knows. */
function confirmable(protocol: LogProtocol, node: RaftNode): LogEntry[] {
  if (protocol === "leader-only") return node.log.filter((e) => e.term === node.term);
  let upTo = 0;
  for (let k = 1; k <= node.log.length; k++) {
    const copies = node.match!.filter((m) => m >= k).length;
    if (copies >= MAJORITY && (protocol !== "raft" || node.log[k - 1].term === node.term)) upTo = k;
  }
  return node.log.slice(0, upTo);
}

/**
 * Visits every situation that can be reached from A leading term 1 with empty logs, breadth first, with at most
 * `maxTerm` terms and `maxOrders` client orders. A losing situation is not followed further.
 */
export function exploreRaft(protocol: LogProtocol, { maxTerm = 4, maxOrders = 2 } = {}): RaftReport {
  const start: World = { nodes: RAFT_NODES.map((_, i) => ({ term: i < MAJORITY ? 1 : 0, log: [], match: i === 0 ? [0, 0, 0] : null })), confirmed: [] };
  const report: RaftReport = { states: 0, losing: 0, witness: null };
  const seen = new Set<string>();
  interface Item { w: World; parent: Item | null; actor: string; text: string }
  let layer: Item[] = [{ w: start, parent: null, actor: "", text: "" }];
  seen.add(JSON.stringify(start));

  const trace = (item: Item): RaftEvent[] => {
    const out: RaftEvent[] = [];
    for (let i: Item | null = item; i?.parent; i = i.parent) out.unshift({ actor: i.actor, text: i.text, nodes: i.w.nodes, confirmed: i.w.confirmed.map((e) => e.order) });
    return out;
  };
  /** Adds what the leader can confirm now, and returns the words for it. */
  const confirm = (w: World, i: number): string => {
    const fresh = confirmable(protocol, w.nodes[i]).filter((e) => !has(w.confirmed, e));
    w.confirmed = [...w.confirmed, ...fresh];
    return fresh.length ? `, and confirms ${fresh.map((e) => e.order).join(" and ")} to the client` : "";
  };

  while (layer.length) {
    const next: Item[] = [];
    for (const item of layer) {
      report.states += 1;
      const push = (w: World, actor: string, text: string, lost = false) => {
        const key = JSON.stringify(w);
        if (seen.has(key)) return;
        seen.add(key);
        const child = { w, parent: item, actor, text };
        if (!lost) return void next.push(child);
        report.states += 1;
        report.losing += 1;
        report.witness ??= trace(child);
      };
      const copy = (): World => ({ nodes: item.w.nodes.map((n) => ({ ...n })), confirmed: item.w.confirmed });
      const taken = new Set(item.w.nodes.flatMap((n) => n.log.map((e) => e.order)));

      for (let i = 0; i < N; i++) {
        const me = item.w.nodes[i], name = RAFT_NODES[i];
        // A client sends the next order to a node that takes itself for the leader.
        const order = ORDERS[Math.max(-1, ...[...taken].map((o) => ORDERS.indexOf(o))) + 1];
        if (me.match && order && ORDERS.indexOf(order) < maxOrders) {
          const w = copy(), log = [...me.log, { term: me.term, order }];
          w.nodes[i] = { ...me, log, match: me.match.map((m, j) => (j === i ? log.length : m)) };
          push(w, `Node ${name}`, `takes order ${order} from a client in term ${me.term}${confirm(w, i)}`);
        }
        for (let j = 0; j < N; j++) {
          if (j === i || !me.match) continue;
          const them = item.w.nodes[j], w = copy();
          if (them.term > me.term) {
            w.nodes[i] = { ...me, term: them.term, match: null };
            push(w, `Node ${name}`, `hears of term ${them.term} from ${RAFT_NODES[j]} and steps down`);
          } else {
            w.nodes[j] = { term: me.term, log: me.log, match: null };
            w.nodes[i] = { ...me, match: me.match.map((m, k) => (k === j ? me.log.length : m)) };
            push(w, `Node ${name}`, `copies its log to ${RAFT_NODES[j]}${confirm(w, i)}`);
          }
        }
        // It stands for election, and asks one other node or both.
        const others = [0, 1, 2].filter((j) => j !== i);
        for (const voters of [[others[0]], [others[1]], others]) {
          const term = Math.max(me.term, ...voters.map((j) => item.w.nodes[j].term)) + 1;
          if (term > maxTerm) continue;
          if (protocol !== "any-vote" && !voters.every((j) => atLeastAsNew(me.log, item.w.nodes[j].log))) continue;
          const w = copy();
          for (const j of voters) w.nodes[j] = { ...w.nodes[j], term, match: null };
          w.nodes[i] = { term, log: me.log, match: RAFT_NODES.map((_, k) => (k === i ? me.log.length : 0)) };
          const missing = item.w.confirmed.filter((e) => !has(me.log, e));
          push(w, `Node ${name}`, `${me.match ? "restarts, and " : ""}is elected for term ${term} with the vote of ${voters.map((j) => RAFT_NODES[j]).join(" and ")}${missing.length ? `, without ${missing.map((e) => e.order).join(" and ")}` : ""}`, missing.length > 0);
        }
      }
    }
    layer = next;
  }
  return report;
}
