// Refactor Arena packages (GDD §5.5, CUR L9): legacy C++ with a green suite, a refactoring goal, and goal tests.
import type { WorkshopFile } from "@/lib/workshop/types";

/** A plausible refactor that must be rejected, and which suite catches it. */
export interface WrongRefactor {
  /** Folder under `wrong/`. */
  dir: string;
  /** "behaviour": the green suite turns red (the refactor changed behaviour). "goal": behaviour kept, goal not reached. */
  fails: "behaviour" | "goal";
  /** Tests (`Suite.Name`) that must be among the failures of that suite. */
  failingTests: string[];
  /** The slip, in the editorial's words. */
  reason: string;
}

export interface RefactorMeta {
  id: string;
  title: string;
  /** The stated goal shown above the editor ("introduce Strategy", "remove the god class"). */
  goal: string;
  concepts: string[];
  /** Senior Review rule ids the legacy code triggers and the refactor must remove. */
  targets: string[];
  /** A 3-rung ladder: nudge, direction, near-solution. */
  hints: [string, string, string];
  wrong: WrongRefactor[];
}

/** A Refactor Arena module as loaded from disk (`content/refactor/<id>/`). */
export interface RefactorPackage {
  meta: RefactorMeta;
  prompt: string;
  /** Editorial: the refactoring steps, the trade-offs and what over-applying the pattern would cost. */
  editorial: string;
  /** The smelly but working code the player starts from. Every file here is editable. */
  legacy: WorkshopFile[];
  reference: WorkshopFile[];
  /** The green suite, visible to the player: legacy passes it and so must every refactor. */
  tests: WorkshopFile[];
  /** Hidden goal tests: legacy fails them (often by not compiling), the refactor passes them. */
  goal: WorkshopFile[];
  wrong: Record<string, WorkshopFile[]>;
}
