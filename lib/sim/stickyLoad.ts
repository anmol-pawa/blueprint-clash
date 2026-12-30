/**
 * Work that stays on one server (sticky sessions, WebSockets, long HTTP/2 connections) when servers are added.
 *
 * `sessions` are open all the time: they end after an average of `length` seconds (exponential), and new ones start at the
 * same overall rate. At t = 0 the fleet grows from `before` to `after` servers. Open sessions do not move. The results are
 * averages; the exact number on one server varies around them. Every session is assumed to cause the same load.
 */
export type NewSessionRule = "round-robin" | "least-connections";

export interface StickySpec {
  sessions: number;
  length: number;
  before: number;
  after: number;
}

function validate(s: StickySpec): void {
  if (!(s.sessions > 0) || !(s.length > 0)) throw new RangeError("sessions and length must be positive");
  if (!Number.isInteger(s.before) || s.before < 1 || !Number.isInteger(s.after) || s.after <= s.before) throw new RangeError("the fleet must grow by whole servers");
}

/** Average sessions on each old and each new server, `t` seconds after the new ones joined. */
export function sessionsPerServer(s: StickySpec, rule: NewSessionRule, t: number): { old: number; added: number } {
  validate(s);
  if (!(t >= 0)) throw new RangeError("t must not be negative");
  const left = Math.exp(-t / s.length), even = s.sessions / s.after, start = s.sessions / s.before;
  // Round robin gives every server an equal part of the new sessions. Least connections gives all of them to the new servers
  // until these have caught up.
  const old = rule === "round-robin" ? even + (start - even) * left : Math.max(even, start * left);
  return { old, added: (s.sessions - s.before * old) / (s.after - s.before) };
}

/** Seconds until least connections has evened out the fleet. Round robin only gets closer and closer. */
export function secondsToEven(s: StickySpec): number {
  validate(s);
  return s.length * Math.log(s.after / s.before);
}

/** Share of the open sessions (or requests) that are cut off when a server stops `drain` seconds after its last new one. */
export function cutOff(drain: number, length: number): number {
  if (!(drain >= 0) || !(length > 0)) throw new RangeError("drain must not be negative and length must be positive");
  return Math.exp(-drain / length);
}
