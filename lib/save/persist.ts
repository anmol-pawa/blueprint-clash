import type { SaveData } from "./schema";
import { indexedDbSaveStore, loadSave, updateSave, type SaveStore } from "./store";

let queue: Promise<unknown> = Promise.resolve();

/**
 * Loads the slot, applies `apply` and writes it back, one call after the other, so two quick updates cannot overwrite
 * each other. Resolves to the new save, or null when storage is unavailable or holds a save this game cannot read
 * (progress is optional: the caller carries on either way).
 */
export function persist(apply: (d: SaveData) => void, store?: SaveStore): Promise<SaveData | null> {
  const run = queue.then(async () => {
    try {
      const s = store ?? indexedDbSaveStore();
      const { data, warning } = await loadSave(s, Date.now());
      return warning ? null : await updateSave(s, data, apply, Date.now());
    } catch {
      return null;
    }
  });
  queue = run;
  return run;
}
