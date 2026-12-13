# Editorial: the 70-line quote

## The smell
`quote` does six jobs, and its comments say so. Each job is a business rule (what can ship, what a parcel weighs, where it goes, what it costs), yet none of them can be called alone: to test "one gram over 500 g bills as 1 kg" you build a shipment, quote it, and read the total back through express, remote and fuel. A rule buried this deep gets changed by editing the middle of a long function and hoping the receipt tests notice.

## The safe sequence
1. Run the green suite. It pins every receipt line, so it will catch a reordered step.
2. Name the literals first (`kMaxParcelGrams`, `kFuelPercent`, the tariff table). It is a pure rename, and it shows which numbers belong to which step.
3. Extract the steps that only *read*: `parcelProblem`/`problemWith`, `billableGrams` for one parcel, `zoneFor`, `fuelCents`. Each takes its inputs as parameters and returns a value. Run the suite after each one, and replace the inline code with the call in the same step, so the old lines are gone, not duplicated.
4. Look at what is left: `price` changes four times (base, express, remote, fuel). That running total is the order of the business rules, so it stays in `quote`; extract what each step *computes* (`baseCents`, `expressCents`, `remoteCents`), not the mutation.
5. Read `quote` top to bottom. It should read like the comments did: validate, weigh, zone, price, receipt.

## Design notes and trade-offs
- **Free functions, not private methods.** The steps need no state, so they are free functions in a namespace: callable from tests without a calculator, and impossible to couple to members later by accident. Private methods would remove the finding but keep the rules untestable except through `quote`; the usual workaround (making them public or befriending a test) is a sign they wanted to be free functions. If the steps later need configuration (a tariff table per customer), they move into a small `Tariff` or `PricingRules` object passed in, which is the next refactor, not this one.
- **Keep the accumulator visible.** A tempting alternative is a `PriceBuilder` that every step mutates. It hides the one thing a reviewer must check, the order of surcharges, behind method calls. Pure steps plus one visible running total keep the order in a single screen.
- **Granularity.** Splitting until every function is three lines makes the reader jump around. A step earns a name when it is a rule someone could change on its own (the volumetric divisor, the fuel rate) or a condition worth testing alone. `line()` exists only because the receipt format repeats five times.
- **Header-only `inline`.** The arena keeps one header, so the steps are `inline`. In a real codebase the namespace would have a `.cpp` and only the steps other code needs would be in the header; the rest go in an anonymous namespace and are tested through those.
- **Integer cents stay.** `price * 3 / 2` and `price * 8 / 100` truncate. That is the contract the tests pin; a cleanup is not the moment to switch to `double` or to "fix" rounding.

## Over-applying it
A 40-line function that reads straight down (a parser over one grammar, a `switch` over message types with one line per case) is often clearer long than chopped into helpers that each make sense only in context. Extract when the pieces are rules someone will change or test on their own, or when locals live far from their use. Do not extract to satisfy a line counter: the rule's 40-line limit is a prompt to look, not a verdict.

## Interview signal
SDE II: extracts the steps and keeps the tests green. Senior: spots the accumulating local and the loop that checks two rules per parcel before moving anything, extracts read-only steps first, and replaces rather than copies. Staff: says which steps deserve to be public, where the tariff data should live once it varies by customer or season, and how to ship a rule change (a versioned tariff, a shadow quote compared against the old one) without a big-bang release.

## Follow-ups
- Peak season adds 12% between base and express, but only for domestic standard parcels. Where does it go, and which test proves the order?
- The volumetric divisor becomes per-customer. What changes in `billableGrams`'s signature, and who supplies the value?
- Quotes must be reproducible for audits a year later. What do you store with each quote?
