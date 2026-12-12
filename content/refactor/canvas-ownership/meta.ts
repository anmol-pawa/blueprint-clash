import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "canvas-ownership",
  title: "Raw-new canvas: let the types own it",
  goal: "Replace every raw `new` and hand-written `delete` with `std::unique_ptr`. `makeShape` returns a `std::unique_ptr<Shape>`, `Canvas` stores `unique_ptr`s, takes them by value in `add` and `replace`, and gains `take(index)` to hand a shape back. `Canvas` becomes move-only (copies deleted, moves defaulted, no hand-written destructor body), and nothing leaks on `remove`, `replace` or a failed `load`. Keep every existing test green.",
  concepts: ["RAII", "unique_ptr ownership transfer", "rule of zero", "move-only types", "sink parameters", "exception- and early-return safety"],
  targets: ["raw-new"],
  hints: [
    "Read each function that touches `shapes_` and ask: when this pointer leaves the vector, who deletes it? `remove` and `replace` quietly answer \"nobody\", and copying a `Canvas` answers \"both copies\" (a double delete). The destructor and the manual cleanup in `load` are the only places that get it right.",
    "Change the return type of `makeShape` to `std::unique_ptr<Shape>` and build shapes with `std::make_unique`. Store `std::vector<std::unique_ptr<Shape>>`. Take `std::unique_ptr<Shape>` by value in `add` and `replace` (a sink parameter: the caller must `std::move` or pass a temporary), and `std::move` it into the vector.",
    "Delete the body of `~Canvas()` and the manual loops in `clear()` and `load()`: the vector of `unique_ptr`s frees everything. Declare the copy operations `= delete` and the moves `= default` (noexcept): `std::vector` does not constrain its copy constructor, so a trait check would otherwise still report `Canvas` as copyable. Keep `load` all-or-nothing by parsing into a local `std::vector<std::unique_ptr<Shape>>` and moving it in only when every spec parsed. Add `std::unique_ptr<Shape> take(std::size_t index)` that moves the element out, erases the slot and returns it (empty when out of range). `bringToFront` can be one `std::rotate`.",
  ],
  wrong: [
    { dir: "swap_remove", fails: "behaviour", failingTests: ["Canvas.RemoveKeepsOrder"], reason: "While the code was open, `remove` was \"optimised\" to swap the last shape into the hole and pop the back, which is O(1) instead of O(n). The vector is a draw order, so order is behaviour: removing the bottom shape now teleports the top shape to the bottom. Keep refactors and behaviour changes in separate commits." },
    { dir: "load_as_you_go", fails: "behaviour", failingTests: ["Load.AllOrNothing"], reason: "Reasons that the temporary vector in `load` only existed to clean up raw pointers, so with `unique_ptr` it can go. It also existed to make `load` all-or-nothing: shapes before a bad spec are now left on the canvas. RAII removes the need for cleanup code, not the need for a transaction." },
    { dir: "shared_everywhere", fails: "goal", failingTests: ["Goal.CanvasIsMoveOnly", "Goal.TakeHandsOwnershipBack"], reason: "Uses `std::shared_ptr` for every shape, so nothing leaks and every old test passes. But ownership is now shared where nothing needed sharing: copying a `Canvas` compiles again and both copies point at the same shapes, every add pays for an atomic reference count, and `take` can no longer promise the caller sole ownership. Reach for `shared_ptr` when lifetimes really are shared, not to avoid deciding." },
  ],
};
