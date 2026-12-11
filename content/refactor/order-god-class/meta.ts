import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "order-god-class",
  title: "The order god class: extract its collaborators",
  goal: "Split `OrderProcessor` into collaborators with one reason to change each: an `Inventory`, a `Pricing` calculator, and a `Notifier` interface the processor owns and can be given. The processor keeps its public API and coordinates; every existing test stays green.",
  concepts: ["extract class", "single responsibility", "dependency injection", "facade", "unique_ptr ownership", "refactoring under a green suite"],
  targets: ["god-class"],
  hints: [
    "List what `OrderProcessor` knows about: stock, prices, coupons and tax, placed orders and revenue, and how customers hear about things. Each item that could change for its own reason (a new tax region, an SMS gateway, a warehouse service) is a candidate class.",
    "Extract the leaves first, because nothing depends on them: `Pricing` (coupon and tax arithmetic, no state) and `Inventory` (stock with an all-or-nothing `reserve`). Then put messaging behind `Notifier` with a built-in `OutboxNotifier` so `outbox()` still works. Run the suite after each extraction.",
    "`place` becomes: validate, `if (!inventory_.reserve(o.items)) return reject(o, \"out of stock\");`, `total = pricing_.total(prices_.subtotal(o.items), o.coupon, o.region)`, record it, `notifier_->send(...)`. Keep `inStock`'s per-SKU summing inside `Inventory::reserve`, and keep the discount before the tax.",
  ],
  wrong: [
    { dir: "tax_before_discount", fails: "behaviour", failingTests: ["Place.CouponComesOffBeforeTax"], reason: "While moving the arithmetic into `Pricing::total`, it taxes the full subtotal and then subtracts the coupon. The order of two lines was a business rule (tax is charged on what the customer pays), and the suite pins it: 10,000 cents with SAVE10 in the EU must be 10,800, not 11,000." },
    { dir: "repeated_sku", fails: "behaviour", failingTests: ["Stock.RepeatedSkuLinesAreSummed"], reason: "`Inventory::reserve` checks each line on its own instead of summing lines for the same SKU, so two lines of 3 tees pass a stock of 5 and drive it to -1. The legacy helper's map looked like noise; it was the rule." },
    { dir: "notifier_ignored", fails: "goal", failingTests: ["Goal.InjectedNotifierHearsEveryMessage"], reason: "Adds the injecting constructor and stores the notifier, but every message still goes to an internal outbox. The old tests pass because they only read `outbox()`; an injected SMS gateway would never send a thing." },
  ],
};
