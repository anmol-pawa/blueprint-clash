// Node-only loader for Refactor Arena packages on disk. Never imported by the app bundle.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { WorkshopFile } from "@/lib/workshop/types";
import type { RefactorMeta, RefactorPackage } from "./types";

export const REFACTOR_ROOT = join(process.cwd(), "content", "refactor");

async function readDir(dir: string): Promise<WorkshopFile[]> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => /\.(h|hpp|cpp|cc)$/.test(n)).sort();
  } catch {
    return [];
  }
  return Promise.all(names.map(async (n) => ({ path: n, content: await readFile(join(dir, n), "utf8") })));
}

export async function listRefactors(root = REFACTOR_ROOT): Promise<string[]> {
  const ents = await readdir(root, { withFileTypes: true });
  return ents.filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

export async function loadRefactor(id: string, root = REFACTOR_ROOT, metaOverride?: RefactorMeta): Promise<RefactorPackage> {
  const dir = join(root, id);
  const meta = metaOverride ?? ((await import(/* @vite-ignore */ pathToFileURL(join(dir, "meta.ts")).href)) as { meta: RefactorMeta }).meta;
  const wrong: Record<string, WorkshopFile[]> = {};
  for (const w of meta.wrong) wrong[w.dir] = await readDir(join(dir, "wrong", w.dir));
  return {
    meta,
    prompt: await readFile(join(dir, "prompt.md"), "utf8"),
    editorial: await readFile(join(dir, "editorial.md"), "utf8"),
    legacy: await readDir(join(dir, "legacy")),
    reference: await readDir(join(dir, "reference")),
    tests: await readDir(join(dir, "tests")),
    goal: await readDir(join(dir, "goal")),
    wrong,
  };
}
