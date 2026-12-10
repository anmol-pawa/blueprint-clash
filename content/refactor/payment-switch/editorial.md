# Editorial: the payment switch

## The smell
Two `switch` statements over the same type tag are one decision written twice. Adding a method means finding every switch (the compiler warns about a missing enum case only if warnings are on and nobody added a `default`), and nobody outside this file can change a method's rules.

## The safe sequence
1. Run the green suite. It is the contract; you do not edit it.
2. Declare `PaymentMethod` with the three questions each arm answers. Compile; nothing uses it yet.
3. Move one arm at a time into a class (`CardMethod` first, as it has the nested branch), keep the arithmetic byte for byte, and run the suite after each move. A dropped branch shows up at the step that dropped it.
4. Give the processor one owning slot per `MethodType`, install the defaults in the constructor through `use`, and forward `process` and `refundable`. Delete the switches last.

## Design notes and trade-offs
- **Why keep `MethodType`?** Existing callers and stored payments use it, and the tests pin it. Keeping the enum as the lookup key means this refactor changes no call site. The cost: a genuinely new method still needs a new enumerator. If partners must add methods without a release, the next step is a string or registry key (`std::unordered_map<std::string, std::unique_ptr<PaymentMethod>>`), at the price of a lookup that can fail at run time instead of an enum the compiler checks.
- **Array vs map:** four dense enumerators index a `std::array` with no hashing and no missing-key branch. A map is the better choice once keys are sparse or open-ended.
- **Copyability changed.** Legacy was copyable; owning `unique_ptr`s make the processor move-only. No test copies it, and copying shared pricing rules is rarely intended, but say so in the review. If copies are needed, add a virtual `clone()` (Prototype).
- **Integer arithmetic stays.** `p.cents * 29 / 1000` truncates. A `double` rate with rounding is a behaviour change dressed as a cleanup; money code keeps integer cents and makes rounding an explicit, tested decision.
- **Shared helpers:** `isDomestic` and `cappedRefund` are free functions rather than a base-class helper, so the interface stays pure and the concrete classes stay `final`.

## Over-applying it
Strategy pays here because the rules vary per method and must be replaceable from outside. A single `if` on one flag, or a switch that lives in exactly one place and changes once a year, is cheaper to leave alone: a class per branch adds files, indirection and a virtual call to read through. `std::variant` with `std::visit` is the closed-set alternative when every method is known at compile time and nobody outside may add one.

## Interview signal
SDE II: moves the arms into classes and keeps the tests green. Senior: does it in small verified steps, keeps money arithmetic identical, and states the copyability and enum-key trade-offs. Staff: explains when not to do this, and what the migration path to partner-defined methods (registry keys, versioned pricing rules, feature-flagged rollout) would cost.

## Follow-ups
- A method needs a currency conversion service. Where does that dependency enter without the processor knowing about it?
- Fees must be audited: every receipt records which rule version produced it. What changes in the interface?
- Partners can register methods at run time from configuration. What validation happens at `use`?
