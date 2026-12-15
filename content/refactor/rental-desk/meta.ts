import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "rental-desk",
  title: "The nosy front desk: move the rules to the data",
  goal: "`RentalDesk` asks each `Rental` and `Member` for their parts and works out their rules itself. Move the behaviour to the data: a `Rental` prices (`chargeCents`), dates (`dueDay`, `overdueOn`, `lateDays`) and describes itself, a `Member` knows its `discountPercent` and whether it `mayBorrow`, and the desk keeps only what needs the desk: finding records, counting active rentals, and wiring answers together. Every console answer stays the same.",
  concepts: ["feature envy", "Move Method", "tell, don't ask", "information expert", "encapsulation", "passing the outside fact in"],
  targets: ["feature-envy"],
  hints: [
    "Read `RentalDesk::charge` and `RentalDesk::describe`. How many of the lines touch the desk's own members, and how many ask `r` for something? A method that only talks to another object is a method of that object, waiting to move.",
    "Move one rule at a time, starting with the smallest: `dueDay()` on `Rental` (the expression `r.start() + r.days()` appears three times), then `overdueOn`, `lateDays`, `describe`. For the charge, notice it needs one fact from the member: the discount. Do not pass the whole `Member` in; ask the member for `discountPercent()` and pass that number to `Rental::chargeCents(int discountPercent)`.",
    "`canBorrow` is half desk, half member: counting active rentals needs the desk's map, but the limits and the late-return rule belong to the member. Keep a private `activeRentals(name)` in the desk and move the decision to `Member::mayBorrow(int activeRentals)`. Then delete the desk's old `charge`, `describe`, `isOverdue` and `canBorrow` instead of leaving them beside the new ones. Two traps: a same-day return still pays one day, and the plus discount applies only to the booked days, never to late days.",
  ],
  wrong: [
    { dir: "discount_on_late_days", fails: "behaviour", failingTests: ["Return.LateDaysCostHalfAgainAndAreNotDiscounted"], reason: "Moves the charge to `Rental::chargeCents` and, while there, tidies the arithmetic into one `total` with the discount taken off the end. The legacy code discounted only the booked days; late days were never discounted. Moving code is the moment rules get \"simplified\" by accident: move first, with the expression unchanged, and only then rename or restructure, with the tests run in between." },
    { dir: "same_day_is_free", fails: "behaviour", failingTests: ["Return.SameDayReturnPaysOneDay"], reason: "Rewrites `used` as `*returnedOn_ - start_` when moving it, dropping the `std::max(1, ...)` clamp. A tool returned on the day it went out now costs nothing. The clamp was a business rule hiding in a helper expression; a move must carry every guard with it." },
    { dir: "copied_not_moved", fails: "goal", failingTests: ["Goal.TheDeskNoLongerWorksOutOtherObjectsRules"], reason: "Adds `chargeCents`, `describe`, `mayBorrow` and friends to `Rental` and `Member` as copies, and leaves the desk's `charge`, `describe`, `isOverdue` and `canBorrow` in place and in use. The console is unchanged, so the green suite passes, but now every rule exists twice and the next change will be made to one copy only. Senior Review still reports the envious desk methods, and now also calls `Rental` a god class: 16 methods, half of them copies. Move Method ends with the old method deleted, or reduced to a one-line forward during a migration that has an end date." },
  ],
};
