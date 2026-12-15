# Editorial: the nosy front desk

## The smell
Count who each line talks to. In `RentalDesk::charge`, every line asks `r` for something (`start`, `days`, `dailyCents`, `returnedOn`) and one asks `m` for its tier; none uses the desk. `describe` is the same, and `r.start() + r.days()` is computed in three places. That is feature envy: a method more interested in another class's data than in its own. The cost is not style. The rules for a rental live in a class that does not own the data, so `Rental` cannot keep its own invariants, every new rule (weekly rates, a student tier) lands in the desk, and the desk drifts towards a god class whose other members are anaemic records.

## The safe sequence
1. Run the green suite. It pins every console answer, so a rule that changes on the way will show.
2. Move the smallest, most repeated rule first: `Rental::dueDay()`. Replace all three `r.start() + r.days()` with it. Run the suite.
3. Move `isOverdue` to `Rental::overdueOn(today)` and the late-day arithmetic to `lateDays()`. In the desk, the old method becomes a call; then delete the old method and run the suite.
4. Move the charge. It needs one fact the rental does not own: the member's discount. Pass that fact in (`chargeCents(int discountPercent)`) and let the member supply it (`discountPercent()`). Move the expression unchanged; only after the suite is green, name the constants.
5. Split `canBorrow`. Counting active rentals needs the desk's map, so that stays in the desk as a private `activeRentals`. The decision (tier limit, three late returns) moves to `Member::mayBorrow(activeRentals)`.
6. Delete the old desk methods. Read the desk again: it finds records, counts, and wires answers; it no longer knows a single pricing rule.

## Design notes and trade-offs
- **Pass the fact, not the object.** `chargeCents(const Member&)` would move the envy instead of curing it: the rental would now read the member's tier. Passing `discountPercent` keeps each class reading only its own data, and lets a test price a rental with any discount without building a member. The price is a parameter the caller must not forget; a small `Discount` value type is the next step if discounts gain rules of their own.
- **Not every getter must go.** "Tell, don't ask" is a direction, not a ban. The desk still asks a rental for `member()` (to find the member) and `depositCents()` (to settle), because settling is the desk's job: it combines a rental, a member and a reply. Removing those getters would force the rental to know about members or replies.
- **When the outside view is right.** A pricing *policy* that must vary independently of the data (per-branch rates, a promotion engine, A/B tests) is better as a separate Strategy object, even though it reads the rental's fields. Then the envy is deliberate and the boundary is an interface. The same holds for serializers, report writers and Visitors, which read other objects by design. The deciding question: does this rule change when the data's meaning changes (move it to the data), or independently of the data (make it a named policy)?
- **The tier is still a string.** Moving the rules exposes it: `isPlus()` is the only place that compares tiers now, so turning it into an enum or a `Tier` type later is a one-class change. That is the payoff of moving behaviour to the data first.
- **Information expert.** GRASP's information-expert principle says the same thing from the design side: give a responsibility to the class that has the information to fulfil it. Feature envy is the code-review symptom when that was not done.

## Over-applying it
Pushing every computation into the entity it reads turns entities into god classes of their own: a `Rental` that formats emails, prices promotions and writes CSV is no better than the desk was. Rules about one rental's own data belong on the rental; rules that combine several objects, or that vary by deployment or customer, belong in a service or a policy that says so in its name. And a struct that is genuinely data (a DTO, a config, a message) is meant to be read from outside.

## Interview signal
SDE II: moves `charge` and `describe` to `Rental` and keeps the tests green. Senior: notices the one member fact the charge needs and passes it as a value instead of a `Member&`, splits `canBorrow` at the line between desk state and member rules, carries the guards (the one-day minimum, the undiscounted late days) across unchanged, and deletes the old methods. Staff: says which rules should become a policy object rather than entity methods (pricing that changes per branch or promotion), how the tier should become a type, and how to migrate callers of the desk's public `charge` if other teams use it (forward, deprecate, remove, with a date).

## Follow-ups
- Weekly rentals: 7 booked days cost 5 daily rates. Which class changes, and which test proves the late fee still uses the daily rate?
- A student tier gets 20% off but may hold only one tool. What changes if the tier is a string, and what if it is a `Tier` type?
- Branches want their own late-fee multipliers. Does the late fee stay on `Rental`, or become a `LateFeePolicy` passed in? Argue both sides.
- Another team calls `RentalDesk::charge(r, m)` from their billing job. How do you remove it without breaking them?
