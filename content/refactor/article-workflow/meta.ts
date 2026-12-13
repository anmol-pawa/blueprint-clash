import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "article-workflow",
  title: "Flag-driven workflow: name the moves, objectify the stages",
  goal: "Remove every `bool` flag parameter. `review(bool, note)`, `publish(bool, at)` and `withdraw(bool)` become named transitions (`approve`, `reject`, `publishNow`, `schedule`, `unpublish`, `archive`), and the five stage booleans become one State object per stage that knows which actions it allows (`actions()`). The console front door `applyLine` and every existing test stay green.",
  concepts: ["flag arguments", "State pattern", "illegal states unrepresentable", "named transitions", "default refusal", "State vs enum + switch"],
  targets: ["boolean-flag-param"],
  hints: [
    "Read a call site: `review(false, note)`. Without the declaration open you cannot tell whether `false` means reject, skip or draft. Then look at the five booleans: how many of the 32 combinations are legal, and which method stops `approved_` and `published_` being true together?",
    "Split each flagged method into the two functions its `if` already contains: `approve(note)` / `reject(note)`, `publishNow()` / `schedule(at)`, `unpublish()` / `archive()`, and point `applyLine` at them. That removes the findings. For the stages, write a `Stage` base with one virtual per action that refuses by default, and one subclass per stage that overrides only what it allows.",
    "Let each transition return the next stage as `std::unique_ptr<Stage>`, empty for \"refused\"; `Article` keeps `std::unique_ptr<Stage> stage_` and one small helper that swaps in the next stage and returns whether it moved. Keep the data (title, body, note, revisions, clock, publish time) in the plain `ArticleData` struct the stages receive by reference. `status()` and `actions()` ask the current stage. Watch two rules that are easy to lose on the way: a rejection needs a note, and unpublishing a scheduled article returns it to approved, not draft.",
  ],
  wrong: [
    { dir: "reject_without_note", fails: "behaviour", failingTests: ["Review.RejectNeedsANote"], reason: "The legacy `review` guarded rejections with `!approve && note.empty()`, a condition that mixes the flag and the data. When the flag was split, the guard went with the `approve` half and `reject` lost it, so an empty rejection now silently sends the article back. Splitting a flagged method means splitting its guards too: read each condition and decide which half it belongs to." },
    { dir: "cancel_to_draft", fails: "behaviour", failingTests: ["Schedule.UnpublishCancelsTheSchedule"], reason: "Assumes `unpublish` means \"back to draft\" in every stage. The legacy code distinguished two cases inside `withdraw(false)`: a published article goes back to draft, a scheduled one only loses its slot and stays approved. Each State class must carry over the exact transition the old branch made, not the one its name suggests." },
    { dir: "flags_kept", fails: "goal", failingTests: ["Goal.NoFlagArguments"], reason: "Adds the named methods and `actions()` as thin wrappers over the old flag methods, which stay public. Every behaviour test passes and the new names work, but nothing stops a caller writing `publish(true, 0)` again, the five booleans still allow illegal combinations, and Senior Review still reports every flag. Wrapping a smell is a fine first step; leaving it public is not the refactor." },
  ],
};
