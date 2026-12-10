// Native judging of Refactor Arena code (ARCH §3). Node only.
import { DRIVER, judgeNative, type NativeResult } from "@/lib/judge/native";
import type { ProjectFile } from "@/lib/judge/types";
import type { WorkshopFile } from "@/lib/workshop/types";
import type { RefactorPackage } from "./types";

export type RefactorSuite = "behaviour" | "goal";

/** Compiles `code` (the player's files) with one suite, like the browser: no exceptions. */
export function judgeRefactor(pkg: RefactorPackage, code: WorkshopFile[], suite: RefactorSuite): Promise<NativeResult> {
  const files: ProjectFile[] = [DRIVER];
  for (const f of suite === "behaviour" ? pkg.tests : pkg.goal) files.push({ path: `${suite}_${f.path}`, content: f.content, readOnly: true });
  for (const f of code) files.push({ path: f.path, content: f.content });
  return judgeNative(files, { noExceptions: true });
}

export { failedTests } from "@/lib/exercises/verify";
