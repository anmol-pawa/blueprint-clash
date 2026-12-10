import type { WorkshopFile } from "@/lib/workshop/types";
import type { RefactorPackage } from "./types";

const testCount = (files: WorkshopFile[]) => files.reduce((n, f) => n + (f.content.match(/^TEST\(/gm)?.length ?? 0), 0);
const hasTest = (files: WorkshopFile[], id: string) => {
  const [suite, name] = id.split(".");
  return new RegExp(`TEST\\(\\s*${suite}\\s*,\\s*${name}\\s*\\)`).test(files.map((f) => f.content).join("\n"));
};

/** Structural checks that need no compiler. Returns human-readable problems (empty when valid). */
export function validateRefactor(pkg: RefactorPackage): string[] {
  const errs: string[] = [];
  const { meta } = pkg;
  if (!pkg.prompt.trim()) errs.push("prompt.md is empty");
  if (!pkg.editorial.trim()) errs.push("editorial.md is empty");
  if (!meta.goal.trim()) errs.push("no goal stated");
  if (!meta.concepts.length) errs.push("no concepts listed");
  if (!meta.targets.length) errs.push("no targeted Senior Review rules");
  if (meta.hints.some((h) => !h.trim())) errs.push("hint ladder needs three non-empty hints");
  if (!pkg.legacy.length) errs.push("legacy/ has no files");
  if (!pkg.reference.length) errs.push("reference/ has no files");
  const legacyPaths = pkg.legacy.map((f) => f.path).sort().join(",");
  if (pkg.reference.map((f) => f.path).sort().join(",") !== legacyPaths) errs.push("reference/ must keep legacy's file names (tests include them)");
  if (pkg.reference.some((f) => /\bTODO\b/.test(f.content))) errs.push("reference contains a TODO");
  if (testCount(pkg.tests) < 5) errs.push(`only ${testCount(pkg.tests)} behaviour tests; need at least 5`);
  if (testCount(pkg.goal) < 3) errs.push(`only ${testCount(pkg.goal)} goal tests; need at least 3`);

  if (meta.wrong.length < 2) errs.push("need at least 2 wrong refactors");
  if (!meta.wrong.some((w) => w.fails === "behaviour")) errs.push("need a wrong refactor that breaks behaviour");
  if (!meta.wrong.some((w) => w.fails === "goal")) errs.push("need a wrong refactor that misses the goal");
  const dirs = meta.wrong.map((w) => w.dir);
  for (const d of dirs.filter((x, i) => dirs.indexOf(x) !== i)) errs.push(`duplicate wrong dir ${d}`);
  for (const w of meta.wrong) {
    if (!pkg.wrong[w.dir]?.length) errs.push(`wrong/${w.dir} has no files`);
    if (!w.reason.trim()) errs.push(`wrong/${w.dir} has no reason`);
    if (!w.failingTests.length) errs.push(`wrong/${w.dir} documents no failing test`);
    const suite = w.fails === "behaviour" ? pkg.tests : pkg.goal;
    for (const t of w.failingTests) if (!hasTest(suite, t)) errs.push(`wrong/${w.dir} cites unknown ${w.fails} test ${t}`);
  }
  return errs;
}
