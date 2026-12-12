# Editorial: raw-new canvas

## The smell
`std::vector<Shape*>` with a comment that says "owns its shapes" is ownership by convention. Every function that touches the vector has to remember the convention, and the legacy code shows how that goes:
- **`remove` leaks.** It erases the pointer and never deletes the shape.
- **`replace` leaks twice.** It overwrites the old pointer without deleting it, and when the index is bad it returns `false` and drops the new shape too, although the caller believed it had handed it over.
- **Copying is a double delete.** `Canvas` has a destructor but no copy operations, so the compiler writes a copy that duplicates the pointers. Two destructors then delete the same shapes. (Rule of three: if you write a destructor, you almost always need to write or delete the copies.)
- **`makeShape` returns `Shape*`.** The signature says nothing about ownership, so the comment has to.

The careful parts (the destructor, the cleanup loop in `load`) are correct. That is the trap: the code looks maintained, and the leaks sit in the functions nobody re-read.

## Let the types carry ownership
`std::unique_ptr<T>` is a pointer that deletes its object when it dies and cannot be copied, only moved. Using it turns the comment into something the compiler checks.
- **Factories return `unique_ptr`.** `makeShape` returning `std::unique_ptr<Shape>` says "you own this". Ignoring the result frees it; passing it on needs `std::move` or a temporary, which is visible in review.
- **Sink parameters take `unique_ptr` by value.** `add(std::unique_ptr<Shape>)` means "I take it". The caller's pointer is moved into the parameter before the function runs, so even a `replace` that returns `false` frees the shape when the parameter dies. That is why the failed-replace leak disappears without any code for it.
- **Containers hold `unique_ptr`.** `remove`, `replace` and `clear` now free what they drop because destroying or overwriting a `unique_ptr` deletes the old object. The destructor body and both manual loops go away.
- **Giving ownership back is a return type.** `take(index)` returns `std::unique_ptr<Shape>`. With raw pointers, "remove it and give it to me" was a feature you could not safely offer.

## The safe sequence
1. Change `makeShape` to return `std::unique_ptr<Shape>` (built with `std::make_unique`) and, in the same step, the vector to `std::vector<std::unique_ptr<Shape>>` with `add`/`replace` taking `std::unique_ptr<Shape>` by value. They have to move together: the suite passes `makeShape(...)` straight to `add`. Fix each compile error with `std::move`. Run the suite.
2. Rewrite `load` to parse into a local `std::vector<std::unique_ptr<Shape>>` and move it in at the end. Run the suite.
3. Delete the destructor body and the manual `delete` loops. Run the suite.
4. Make the type honest about copies: `Canvas(const Canvas&) = delete;` and the copy assignment, with defaulted `noexcept` moves. Run the suite.
5. Add `take`. Then, in a separate commit if at all, consider performance changes.

## Design notes and trade-offs
- **Rule of zero, almost.** A class whose members manage themselves needs no destructor and no copy or move code. Here the compiler would refuse to instantiate a `Canvas` copy anyway, but `std::vector` does not constrain its copy constructor, so `std::is_copy_constructible<Canvas>` would still say `true`. Generic code (containers, `std::optional`, test traits) asks that trait. Declaring the copies `= delete` and the moves `= default` costs five lines and makes the type tell the truth.
- **`noexcept` moves matter.** `std::vector<Canvas>` only moves elements on reallocation when the move constructor is `noexcept`; otherwise it falls back to copying, which here would not compile.
- **`unique_ptr` vs `shared_ptr`.** `shared_ptr` also fixes the leaks, and it is the right tool when lifetimes really are shared (a cache entry held by several readers, a node in a graph with several parents). It costs a control block, atomic reference counting on every copy, and the loss of a clear owner; cycles leak unless you add `weak_ptr`. A canvas owns its shapes outright, so sole ownership is the honest model.
- **Values instead of pointers?** If the set of shapes were closed and small, `std::vector<std::variant<Rect, Square, Label>>` avoids heap allocation and virtual calls entirely. It trades away open extension (a new shape means editing the variant), which matters here because tests add their own `Shape`.
- **Non-owning access.** Functions that only read a shape should take `const Shape&` (or `const Shape*` when "none" is valid), not a `unique_ptr`. Passing `const std::unique_ptr<Shape>&` couples the callee to how the caller stores the object.
- **Order is behaviour.** `remove` is O(n) because it shifts later shapes. Swap-and-pop is O(1) but changes draw order. If removal cost ever matters, measure first; a canvas with thousands of shapes might use a stable index or a linked structure, and that is a behaviour change to agree on, not part of this refactor.

## Over-applying it
Not every pointer should become a smart pointer. Observers, back-references and parameters that only use an object should stay raw pointers or references; wrapping them in `shared_ptr` "to be safe" spreads ownership and creates cycles. Nor does RAII mean every class needs a hand-written resource wrapper: most of the time the standard ones (`unique_ptr`, `vector`, `string`, `lock_guard`, `fstream`) already own the resource.

## Interview signal
- **SDE II:** finds the leaks and the double delete, replaces raw pointers with `unique_ptr`, uses `make_unique` and `std::move` correctly.
- **Senior:** explains sink parameters (why the failed `replace` no longer leaks), the rule of three/five/zero, keeps `load` transactional, and keeps the behaviour-changing "optimisation" out of the refactor.
- **Staff:** reasons about ownership as an API contract across a codebase: where `unique_ptr`, `shared_ptr`, references and `variant` each belong, what `noexcept` moves buy in containers, and how to migrate a large raw-pointer codebase incrementally (factories first, then containers, then call sites), with sanitizers in CI to catch what review misses.

## Follow-ups
- Add `std::unique_ptr<Shape> clone() const` to `Shape` and give `Canvas` a deep `copy()` method. When is an explicit copy better than a copy constructor?
- Shapes must be shared between two canvases (a symbol library). What changes, and where would you put `shared_ptr` and `weak_ptr`?
- How would you catch the original leaks automatically? (AddressSanitizer's leak checker, or a counting test double like the goal tests use.)
