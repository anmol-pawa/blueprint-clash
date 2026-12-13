import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "shipping-quote",
  title: "The 70-line quote: extract the steps, keep the outline",
  goal: "Break `ShippingCalculator::quote` into named steps in `namespace shipping` (`problemWith`, `billableGrams`, `zoneFor`, `baseCents`, `expressCents`, `remoteCents`, `fuelCents`) so that each rule can be tested on its own, and leave `quote` as a short outline that calls them. Every receipt line and every cent stays the same.",
  concepts: ["Extract Function", "long functions", "accumulating locals", "pure functions", "testable seams", "named constants"],
  targets: ["long-function"],
  hints: [
    "The comments in `quote` already name its steps: check, weigh, zone, price, remote, fuel. Each comment is a function name waiting to happen. Which locals does each step read, and which does it change?",
    "Extract the steps that only read (`problemWith`, `billableGrams` for one parcel, `zoneFor`, `fuelCents`) first: they take their inputs as parameters and return a value, with no `Quote` in sight. Leave the one local that keeps changing, `price`, in `quote`: it is the running total that ties the steps together, and its order is the business rule.",
    "Write the steps as `inline` free functions in `namespace shipping` above the class, give the literals names (`kMaxParcelGrams`, `kFuelPercent`...), and make `quote` call them in the old order: validate, weigh, zone, base, express, remote, fuel, total. Two traps: the old loop checks size and weight together, parcel by parcel, so the first failing parcel wins; and fuel is charged on the price after express and remote, not before.",
  ],
  wrong: [
    { dir: "validation_split", fails: "behaviour", failingTests: ["Validation.FirstBadParcelWins"], reason: "Extracts `hasSize` and `isOverweight` and checks them in two loops: every parcel's size first, then every parcel's weight. Each helper is right on its own, but the error a customer sees changed: when parcel 1 is too heavy and parcel 2 has no size, the old code reported parcel 1. Extracting from inside a loop must keep the loop's order; here the unit of work is one parcel, not one check." },
    { dir: "fuel_before_express", fails: "behaviour", failingTests: ["Express.FuelIsChargedOnTheExpressPrice"], reason: "Computes base, remote and fuel together up front because they \"belong together\", then applies express. The legacy code mutated `price` between those steps, so fuel was charged on the express price. Moving a statement across a mutation of a value it reads changes the result; the accumulating local is the dependency the extraction has to respect." },
    { dir: "copied_not_extracted", fails: "goal", failingTests: ["Goal.BillableWeightRoundsUpToHalfKilos"], reason: "Adds the step functions as fresh copies next to an untouched `quote`. The green suite still passes because `quote` never calls them, and the copy of `billableGrams` rounds to the nearest 500 g instead of up. Two versions of a rule drift; extraction means moving the code and calling it, so that the end-to-end tests guard the same lines the unit tests do. Senior Review still reports the long function." },
  ],
};
