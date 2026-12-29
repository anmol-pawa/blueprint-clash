// Bytes written to disk per byte of new data, and places to look per read, for the two families of storage engines
// (CURRICULUM H5): B-trees that change pages in place, and LSM trees that write sorted runs and merge them later.
//
// The LSM model. Memory is written out as a run of one batch. A level takes `ratio` arrivals; the last of them moves
// everything on the level, as one merged run, to the next one. So the levels count batches like the digits of a number.
//   - levelled: a level is a single run. Every arrival is merged with what is there, and all of it is written again.
//   - tiered: a level keeps up to ratio - 1 runs side by side. An arrival is written once.
// All keys are different, so merging never drops anything. Real engines merge smaller pieces at a time.
import { pagesTouched } from "./accessPath";

export type Compaction = "levelled" | "tiered";

export interface LsmState {
  /** Batches written to disk, for each batch of new data (without the log). */
  writes: number;
  /** Sorted runs on disk now, on average over the load, and at the worst moment. */
  runs: number;
  meanRuns: number;
  maxRuns: number;
  levels: number;
}

/** Loads `batches` batches into an empty LSM tree. */
export function loadLsm(batches: number, ratio: number, how: Compaction): LsmState {
  if (!Number.isInteger(batches) || batches < 1 || !Number.isInteger(ratio) || ratio < 2) throw new RangeError("need whole batches and a ratio of at least 2");
  const digits: number[] = [];
  let written = 0, runs = 0, sum = 0, maxRuns = 0;
  for (let n = 0; n < batches; n++) {
    let size = 1, level = 0;
    while (digits[level] === ratio - 1) {
      runs -= how === "levelled" ? 1 : ratio - 1;
      digits[level++] = 0;
      size *= ratio;
    }
    const there = digits[level] ?? 0;
    written += how === "levelled" ? size * (there + 1) : size;
    runs += how === "levelled" && there > 0 ? 0 : 1;
    digits[level] = there + 1;
    sum += runs;
    maxRuns = Math.max(maxRuns, runs);
  }
  return { writes: written / batches, runs, meanRuns: sum / batches, maxRuns, levels: digits.length };
}

/** Closed form of `writes` after ratio^levels - 1 batches, in the limit of a full tree. */
export const lsmWritesFull = (levels: number, ratio: number, how: Compaction) => levels * (how === "levelled" ? (ratio - 1) / 2 : (ratio - 1) / ratio);

/** Chance that a Bloom filter with this many bits per key and the best number of hash functions says "maybe" for a key that is not there. */
export function bloomFalsePositive(bitsPerKey: number): number {
  const hashes = Math.max(1, Math.round(bitsPerKey * Math.LN2));
  return (1 - Math.exp(-hashes / bitsPerKey)) ** hashes;
}

/**
 * Bytes of pages written per byte of new rows (without the log), for a B-tree whose rows arrive on random pages. A page
 * that gets several rows between two checkpoints is written once. Page splits are left out.
 */
export function btreeRandomWrites(o: { pages: number; pageBytes: number; rowBytes: number; rowsPerCheckpoint: number }): number {
  return (pagesTouched(o.rowsPerCheckpoint, o.pages) * o.pageBytes) / (o.rowsPerCheckpoint * o.rowBytes);
}
