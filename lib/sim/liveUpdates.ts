// News from server to client (CURRICULUM H2): asking again and again, a request that the server holds open, or an open
// stream. News for one user comes at random (Poisson). A message takes half a round trip each way; servers answer at once.

export interface LiveSpec {
  /** News per second for one user. */
  rate: number;
  /** Seconds from client to server and back. */
  roundTrip: number;
}
export interface LiveCost {
  /** Requests per second and user, and those among them that bring no news. */
  requests: number;
  empty: number;
  /** Mean seconds from the news at the server until the client has it. */
  delay: number;
}

function check({ rate, roundTrip }: LiveSpec): void {
  if (!(rate > 0) || !(roundTrip >= 0)) throw new RangeError("bad live spec");
}

/** A request every `interval` seconds. News waits half of it on average. An answer brings all the news since the last one. */
export function polling(s: LiveSpec, interval: number): LiveCost {
  check(s);
  if (!(interval > 0)) throw new RangeError("interval must be positive");
  return { requests: 1 / interval, empty: Math.exp(-s.rate * interval) / interval, delay: interval / 2 + s.roundTrip / 2 };
}

/**
 * The server keeps a request until there is news, for `hold` seconds at most, and the client asks again at once.
 * One cycle is the round trip without a waiting request, then the wait for the first news (none if some came meanwhile).
 * Only the rate × roundTrip messages of that gap have to wait, half of it each on average.
 */
export function longPolling(s: LiveSpec, hold: number): LiveCost {
  check(s);
  if (!(hold > 0)) throw new RangeError("hold must be positive");
  const { rate, roundTrip } = s, quietGap = Math.exp(-rate * roundTrip);
  const cycle = roundTrip + (quietGap * -Math.expm1(-rate * hold)) / rate;
  return { requests: 1 / cycle, empty: (quietGap * Math.exp(-rate * hold)) / cycle, delay: roundTrip ** 2 / 2 / cycle + roundTrip / 2 };
}

/** An open connection (server-sent events or a WebSocket): no requests, one message per piece of news. */
export function stream(s: LiveSpec): LiveCost {
  check(s);
  return { requests: 0, empty: 0, delay: s.roundTrip / 2 };
}
