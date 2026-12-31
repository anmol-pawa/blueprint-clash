// Many answers over few connections (CURRICULUM H2): round trips under HTTP/1.1 and under a multiplexed protocol, and who
// waits when a packet is lost. Each answer has the same number of packets, and each packet is lost independently.

/** Round trips for `answers` requests when a connection carries one at a time (HTTP/1.1 as browsers use it). */
export const serialRounds = (answers: number, connections: number) => Math.ceil(answers / connections);

export type Carrier = { kind: "serial"; connections: number } | { kind: "one-order" } | { kind: "own-order" };

/**
 * Mean share of the answers that finish later than they would without loss.
 * - "serial" (HTTP/1.1): the answers of one connection come one after another, so a loss holds up its own and all later ones.
 * - "one-order" (HTTP/2 over TCP): the answers take turns, packet by packet, and TCP hands over nothing behind a gap.
 * - "own-order" (HTTP/3 over QUIC): the same turns, but only the answer that lost a packet waits.
 */
export function heldUp(c: Carrier, s: { answers: number; packets: number; loss: number }): number {
  const { answers, packets, loss } = s;
  if (!Number.isInteger(answers) || !Number.isInteger(packets) || answers < 1 || packets < 1 || !(loss >= 0) || loss > 1) throw new RangeError("bad stream spec");
  let sum = 0;
  for (let i = 1; i <= answers; i++) {
    // Packets that must all arrive in time for answer i to be complete.
    const needs = c.kind === "own-order" ? packets : c.kind === "one-order" ? (packets - 1) * answers + i : Math.ceil(i / c.connections) * packets;
    sum += 1 - (1 - loss) ** needs;
  }
  return sum / answers;
}

/** Chance that at least one packet of the whole page is lost, so that its last piece may come late. */
export const anyLoss = (s: { answers: number; packets: number; loss: number }) => 1 - (1 - s.loss) ** (s.answers * s.packets);
