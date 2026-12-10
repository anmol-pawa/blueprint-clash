// Line diff size for refactor scoring: lines added plus lines removed, by longest common subsequence.
import type { WorkshopFile } from "@/lib/workshop/types";

/** Lines compared after trimming trailing whitespace; blank lines are ignored so spacing never costs points. */
export function significantLines(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .filter((l) => l.trim() !== "");
}

/** Length of the longest common subsequence of two line lists (O(n·m) time, O(m) memory). */
export function lcsLength(a: string[], b: string[]): number {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[b.length];
}

export interface DiffSize {
  added: number;
  removed: number;
  /** added + removed: the number a reviewer has to read. */
  total: number;
}

/** Diff of one text against another. Moving a line counts as one removal and one addition, as in `git diff`. */
export function diffText(before: string, after: string): DiffSize {
  const a = significantLines(before);
  const b = significantLines(after);
  const common = lcsLength(a, b);
  const removed = a.length - common;
  const added = b.length - common;
  return { added, removed, total: added + removed };
}

/** Diff across a set of files matched by path: a new file is all additions, a deleted file all removals. */
export function diffFiles(before: WorkshopFile[], after: WorkshopFile[]): DiffSize {
  const paths = [...new Set([...before, ...after].map((f) => f.path))].sort();
  let added = 0;
  let removed = 0;
  for (const p of paths) {
    const d = diffText(before.find((f) => f.path === p)?.content ?? "", after.find((f) => f.path === p)?.content ?? "");
    added += d.added;
    removed += d.removed;
  }
  return { added, removed, total: added + removed };
}

/** Par gives the player some slack over the reference diff: 50 % more, rounded up. */
export const PAR_SLACK = 1.5;

export function parFor(legacy: WorkshopFile[], reference: WorkshopFile[]): number {
  return Math.ceil(diffFiles(legacy, reference).total * PAR_SLACK);
}
