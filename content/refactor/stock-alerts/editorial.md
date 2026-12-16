# Editorial: the callback tangle

## The smell
`StockRoom` has four `std::function` members, one per event. A slot holds one function, so every reaction to an event has to live inside the same lambda, and `Shop::wire` becomes the place where unrelated systems are stitched together: the low-stock lambda asks the planner for more *and* checks the mute flag *and* posts to the board. Adding a dashboard means editing that lambda. Assigning the slot a second time compiles and silently disconnects whoever was there. The lambdas capture `this`, so copying a `Shop` leaves the copy's room calling the original's planner. None of this shows up in a test today; all of it shows up in the next change.

## The safe sequence
1. Run the green suite. It pins every console answer, including the order of alerts.
2. Turn the classification into a value first, with no behaviour change: `LevelChange` with `ranOut`, `becameLow` and `cameBack`, built from the same `if / else if` chain. Note the order: out is checked before low, so a drop straight to zero is OUT only. Run the suite.
3. Add `StockObserver` (virtual destructor, one `onLevelChanged`) and the subscriber list on the room, alongside the slots. Make `AuditLog` an observer, subscribe it, and delete `onChange`. Run the suite.
4. Do the same for the planner and the board. Each one now reads the event and decides what it cares about; the board posts nothing when it is not subscribed, so `muted_` disappears and `mute()` becomes `unsubscribe(board_)`.
5. Delete the remaining slots and `wire()`. Delete `Shop`'s copy operations and declare the room after its listeners, so it is destroyed first.

## Design notes and trade-offs
- **One event or one method per event?** One `onLevelChanged(const LevelChange&)` keeps the interface stable: a new kind of change is a new predicate on the event, not a new pure virtual that every listener must implement. The cost is that each listener filters what it gets. With many listeners that care about one rare event, separate methods (with empty defaults) or separate topics are cheaper and say more in the type.
- **Who owns whom.** The room stores `StockObserver*` and owns none of them. That is the usual choice and the usual source of bugs: a listener destroyed while subscribed leaves a dangling pointer. Here the composition root (`Shop`) owns everything and declares the room last. In a larger system, return a move-only RAII `Subscription` handle from `subscribe` that unsubscribes in its destructor, or hold listeners as `std::weak_ptr` and drop expired ones while notifying; both cost an allocation or a lock per listener and remove a whole class of crash.
- **Re-entrancy.** A listener may unsubscribe (itself or another), subscribe someone new, or change stock while being told. The reference notifies from a copy of the list and skips anyone who left meanwhile, so leavers hear nothing more and newcomers start with the next event. A listener that calls `pick` inside a notification would start a nested round of events; that is allowed here, but many systems forbid it or queue the event instead, because nested notifications arrive out of order.
- **Ordering is a promise.** Delivery is in subscription order, and the console depends on it only because the audit line comes before the alerts. Say so in the interface, or decouple listeners enough that order does not matter. Do not let it become an accident that a later "optimisation" (a `std::set` of pointers, ordered by address) breaks.
- **Threads.** Nothing here is thread-safe. A concurrent version copies the list under a mutex and notifies outside it, so a slow listener cannot block subscribers and a listener cannot deadlock by unsubscribing.
- **Keeping one `std::function`.** A single injected function (a clock, a pricing policy) is not this smell: there is exactly one collaborator by design. The smell is several slots standing in for events that more than one party wants.

## Over-applying it
Observer hides control flow: reading `StockRoom::change` no longer tells you that a reorder is requested. For two collaborators that will never change, a direct call (`planner_.onLevelChanged(event)` from a small coordinator) is easier to follow and to debug. A global event bus with string topics is the far end of the same trade: maximal decoupling, and nobody can find who reacts to what. Use Observer when the set of listeners really varies (by configuration, at runtime, or per team), and keep the event types named and typed.

## Interview signal
SDE II: replaces the slots with an observer interface and a vector of listeners, and keeps the tests green. Senior: makes the event a value that classifies itself, keeps `subscribe` idempotent, notifies from a snapshot so a listener can leave mid-notification, states the ownership rule (and deletes `Shop`'s copy), and deletes the flag instead of moving it. Staff: discusses RAII subscription handles versus `weak_ptr`, delivery order as a contract, re-entrant and cross-thread notification, and when an in-process Observer should become a message queue between services (durability, retries, back-pressure), with the delivery guarantees that change.

## Follow-ups
- A dashboard wants a count of parts currently low or out. Write it as a listener; which events must it handle so the count never drifts?
- Make `subscribe` return a `Subscription` that unsubscribes on destruction. What happens if the room is destroyed first, and how do you make that safe?
- The planner should batch reorders and send them every hour. Does the planner stay a listener, or should the room publish to a queue? What is lost if the process crashes between the event and the batch?
- Two threads pick parts concurrently. Where do you lock, and why must you not hold the lock while calling listeners?
