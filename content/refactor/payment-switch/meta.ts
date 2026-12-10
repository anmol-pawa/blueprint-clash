import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "payment-switch",
  title: "The payment switch: give each method its own class",
  goal: "Introduce a `PaymentMethod` interface (Strategy) so a method's fee, route and refund rules can be replaced through `PaymentProcessor::use` without editing the processor. Keep every existing test green.",
  concepts: ["replace conditional with polymorphism", "Strategy", "open/closed principle", "unique_ptr ownership", "refactoring under a green suite"],
  targets: ["type-tag-switch"],
  hints: [
    "Both switches ask the same question (which method is this?) and then answer three smaller ones: what is the fee, where does it route, how much comes back. Those three answers are the interface.",
    "Declare `PaymentMethod` with a virtual destructor and three pure virtual functions, move each `case` arm into its own class, and keep one `std::unique_ptr<PaymentMethod>` per `MethodType` in the processor. The constructor installs the four defaults through `use`.",
    "`process` becomes `const PaymentMethod& m = methodFor(p.type); const long long fee = m.fee(p); return Receipt{p.cents + fee, fee, m.route(p)};` and `refundable` forwards to `methodFor(p.type).refundable(p, requested)`. Move the integer arithmetic unchanged: `p.cents * 29 / 1000`, not a double rate.",
  ],
  wrong: [
    { dir: "rounded_fee", fails: "behaviour", failingTests: ["Card.DomesticFeeIsPercentPlusFixed"], reason: "Rewrites the card fee as `llround(cents * 0.029)`. It looks tidier, but legacy truncated (1999 cents gives 57, not 58): a refactor must not change a single cent of output, however reasonable the new rounding seems." },
    { dir: "lost_surcharge", fails: "behaviour", failingTests: ["Card.CrossBorderAddsOnePercent"], reason: "Moves the card arm into `CardMethod` but drops the nested cross-border branch on the way. Moving code in small steps, running the suite after each, catches this at the step that caused it." },
    { dir: "refund_switch", fails: "goal", failingTests: ["Goal.InjectedMethodDecidesRefunds"], reason: "Half-migrated: fees and routes go through the strategy, but `refundable` still switches on the type. Every test that existed still passes, yet an injected method's refund rule is ignored and the type switch Senior Review flagged is still there." },
  ],
};
