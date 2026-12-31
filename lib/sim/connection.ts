// What a new connection costs (CURRICULUM H2): round trips until the first byte, and the rounds that slow start needs for
// the rest. Exact for a link without loss and with bandwidth to spare; the server's own time is not included.

export type Handshake = "tls12" | "tls13" | "quic" | "tls13-resumed" | "quic-resumed" | "warm";

/**
 * Round trips spent before the request can leave: TCP takes one, TLS 1.2 two, TLS 1.3 one. QUIC does both in one.
 * A resumed connection sends its first request along with the TLS greeting (0-RTT), so that part costs nothing.
 */
const TRIPS: Record<Handshake, { transport: number; tls: number }> = {
  tls12: { transport: 1, tls: 2 },
  tls13: { transport: 1, tls: 1 },
  quic: { transport: 1, tls: 0 },
  "tls13-resumed": { transport: 1, tls: 0 },
  "quic-resumed": { transport: 0, tls: 0 },
  warm: { transport: 0, tls: 0 },
};

export interface FirstByte { transport: number; tls: number; request: number; total: number }

/** Seconds until the first byte of the answer. `behind` is the time that the near end needs to fetch it from further away. */
export function firstByte(handshake: Handshake, roundTrip: number, behind = 0): FirstByte {
  if (!(roundTrip >= 0) || !(behind >= 0)) throw new RangeError("times must not be negative");
  const t = TRIPS[handshake], transport = t.transport * roundTrip, tls = t.tls * roundTrip, request = roundTrip + behind;
  return { transport, tls, request, total: transport + tls + request };
}

/** Payload of a usual TCP segment on Ethernet, and the first window of a new connection in segments (RFC 6928). */
export const SEGMENT_BYTES = 1460, FIRST_WINDOW = 10;

/** Rounds until `bytes` have arrived on a new connection whose window doubles each round: 10, 20, 40… segments. */
export function slowStartRounds(bytes: number): number {
  if (!(bytes > 0)) throw new RangeError("nothing to send");
  let rounds = 1;
  for (let sent = FIRST_WINDOW; sent * SEGMENT_BYTES < bytes; sent += FIRST_WINDOW * 2 ** rounds, rounds++);
  return rounds;
}

/** Seconds until the last byte of an answer of `bytes` on a new connection. The first of its rounds is the request's own. */
export function lastByte(handshake: Handshake, roundTrip: number, bytes: number, behind = 0): number {
  return firstByte(handshake, roundTrip, behind).total + (slowStartRounds(bytes) - 1) * roundTrip;
}
