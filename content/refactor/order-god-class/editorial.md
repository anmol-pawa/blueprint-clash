# Editorial: the order god class

## The smell
`OrderProcessor` has five reasons to change: stock rules, prices, coupon and tax rules, the order ledger, and how customers are told. Each lives in private helpers that share one bag of maps, so a change to any of them means reading all of them, and none can be tested without placing an order. Senior Review's god-class rule is a proxy (18 member functions against a limit of 12); the real signal is that the method list falls into groups that never touch each other's fields.

## Find the seams
Group the private state by which methods use it:
- `stock_`: `stockOf`, `restock`, `inStock`, `reserve`, `release`. That is `Inventory`.
- `prices_`: `addProduct`, `subtotal`, part of `validate`. That is `PriceList`.
- No state at all: `discountFor`, `taxFor`. That is `Pricing`, a pure calculator.
- `placed_`, `revenue_`: `place`, `cancel`, `openOrders`. That is `OrderBook`.
- `outbox_`: `send`, `outbox`. That becomes the `Notifier` seam.

What is left in `OrderProcessor` is the order of operations: validate, reserve, price, record, tell the customer. That is the job of a coordinator (a small facade), and it is what the existing tests exercise.

## The safe sequence
1. Extract `Pricing` first: it has no state, so moving it cannot break anything but arithmetic, and the suite checks the arithmetic. Keep the discount before the tax.
2. Extract `Inventory`, moving `inStock` into `reserve` so the check and the take are one call that cannot be separated. Keep the per-SKU summing.
3. Extract `PriceList` and `OrderBook`. `OrderBook::cancel` returns `std::optional<PlacedOrder>` so the processor learns both "did it cancel" and "what to release" in one step.
4. Introduce `Notifier` with an `OutboxNotifier` default, add the injecting constructor, and route every `send` through it. Run the suite after each step.

## Design notes and trade-offs
- **Why does `outbox()` survive?** It is public API and the suite reads it. The reference keeps it as a compatibility view of the built-in notifier and documents that it is empty after injection. A reviewer will ask about it; the honest answer is "deprecated, kept until callers move to their own notifier". The alternative (an outbox that records even when a notifier is injected) gives the processor a second job again.
- **Owning vs borrowing the notifier.** `unique_ptr` makes lifetime obvious and the goal tests check it. A `Notifier&` would let one notifier serve many processors but makes the caller keep it alive; `shared_ptr` hides who owns it. Pick ownership unless sharing is a real requirement.
- **Value members vs injected interfaces.** `Inventory`, `PriceList` and `Pricing` are held by value: they are pure in-process logic with no I/O, so an interface would be indirection nobody uses yet. `Notifier` gets an interface because it is the one collaborator that talks to the outside world and that tests need to replace. When a warehouse service arrives, `Inventory` becomes the next interface, and the processor does not change.
- **Copyability changed.** The legacy class was copyable; owning a `unique_ptr` makes the processor move-only. The test helper that returns a processor by value still compiles because of guaranteed copy elision. Say so in review.
- **Static local for the empty outbox.** Returning `const std::vector<std::string>&` from a function-local static keeps the signature unchanged without allocating per call. It is thread-safe to initialise since C++11.

## Over-applying it
Splitting into one class per method (a `CouponValidator`, a `TaxRegionResolver`, a `MessageFormatter`) moves the god class's complexity into the wiring and makes every change touch five files. Extract along the reasons to change you can name today, keep in-process helpers as concrete values, and add interfaces where something real must be swapped (I/O, tests, third parties).

## Interview signal
SDE II: extracts classes and keeps the suite green. Senior: finds the seams from the data each method touches, extracts leaves first, preserves the subtle rules (discount before tax, summed SKUs, all-or-nothing reservation), and states the `outbox()` compatibility cost. Staff: discusses what becomes a service boundary later (inventory reservations across processes need idempotency keys and a saga or reservation expiry), and when not to split further.

## Follow-ups
- Inventory moves to a warehouse service with network calls. What does the `Inventory` interface look like, and what happens to `place` if the reservation succeeds but recording the order fails?
- Notifications must not delay checkout. Where does a queue go, and what does the customer see if the gateway is down?
- Tax rules become per-country tables updated monthly. Who owns the table, and how do you price an order placed before a change but cancelled after it?
