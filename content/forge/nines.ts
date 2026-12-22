import { availabilityParallel, availabilitySeries, downtimePerYearSeconds } from "@/lib/estimation";
import type { Scenario, Values } from "@/lib/forge/types";
import { num, pct, time } from "./shared";

const chain = (v: Values) => availabilitySeries(Array.from({ length: v.deps }, () => v.dep));

export const nines: Scenario = {
  id: "nines",
  title: "Counting nines",
  blurb: "Turn availability into hours, then see what chains and replicas do to it.",
  brief: "Checkout promises an availability target. It cannot finish an order unless every service it calls is up. Work in downtime per year: hours are easier to reason about than nines.",
  givens: [
    { key: "slo", label: "Checkout's target", options: [0.999, 0.9995], show: pct },
    { key: "deps", label: "Services every order needs", options: [3, 5], show: num },
    { key: "dep", label: "Availability of each", options: [0.9995, 0.9999], show: pct },
    { key: "node", label: "Availability of one replica", options: [0.99, 0.995], show: pct },
  ],
  steps: [
    {
      key: "budget",
      title: "The error budget",
      prompt: "How much downtime per year does the target allow?",
      quantity: "duration",
      precision: "computed",
      solve: (v) => downtimePerYearSeconds(v.slo),
      hint: "Take one minus the target and multiply by a year: 8,760 hours.",
      working: (v) => `(1 - ${v.slo}) x 8,760 h = ${time(v.budget)}`,
      soWhat: () => "This is the budget for everything: outages, bad releases and planned work. If a rollback takes an hour, count how many bad releases a year that leaves you.",
      traps: [
        { solve: (v) => downtimePerYearSeconds(v.slo) / 12, diagnosis: "That is the budget for one month. The question asks for a year." },
        { solve: (v) => downtimePerYearSeconds(v.slo) * 10, diagnosis: "One nine too few: check where the decimal point is in one minus the target." },
      ],
    },
    {
      key: "chain",
      title: "Services in a chain",
      prompt: "How much downtime per year do the services cause together, if they fail independently?",
      quantity: "duration",
      precision: "computed",
      solve: (v) => downtimePerYearSeconds(chain(v)),
      hint: "All must be up, so availabilities multiply. For small numbers that is nearly the same as adding up the downtimes.",
      working: (v) => `(1 - ${v.dep}^${v.deps}) x 8,760 h = ${time(v.chain)}`,
      soWhat: (v) =>
        v.chain > v.budget
          ? `That is more than the whole budget of ${time(v.budget)}, before checkout has a single fault of its own. Either the target changes, or some of these calls must stop being required: queue them, cache them, or carry on without them.`
          : `That uses ${pct(Number((v.chain / v.budget).toFixed(2)))} of the budget of ${time(v.budget)} before checkout has a single fault of its own. It fits, but each new required call takes another slice.`,
      traps: [
        { solve: (v) => downtimePerYearSeconds(v.dep), diagnosis: "That is one service. An order needs all of them to be up." },
      ],
    },
    {
      key: "pair",
      title: "Two replicas",
      prompt: "Checkout itself runs on two replicas and needs one of them. How much downtime per year is left, if they fail independently?",
      quantity: "duration",
      precision: "computed",
      solve: (v) => downtimePerYearSeconds(availabilityParallel([v.node, v.node])),
      hint: "It is down only when both are down at once: square the chance that one is down, then multiply by 8,760 hours.",
      working: (v) => `(1 - ${v.node})^2 x 8,760 h = ${time(v.pair)}`,
      soWhat: () => "A big gain from modest machines, but only on paper. Replicas share releases, configuration, a region and a load balancer, and those shared causes set the real floor. Say the word independent aloud, then question it.",
      traps: [
        { solve: (v) => downtimePerYearSeconds(v.node), diagnosis: "That is a single replica. The second one covers for it most of the time." },
        { solve: (v) => 2 * downtimePerYearSeconds(v.node), diagnosis: "You added the two, which is the rule for a chain. Replicas back each other up, so the chances of being down multiply." },
      ],
    },
  ],
  say: (v) =>
    `${pct(v.slo)} allows ${time(v.budget)} of downtime a year. ${num(v.deps)} required services at ${pct(v.dep)} each already cost ${time(v.chain)}, so ${v.chain > v.budget ? "I would make some of them optional before adding replicas" : "the target is reachable, and I would keep the list of required calls short"}.`,
  atTenX: "Traffic does not change these sums, but the organisation does: ten times the services on the request path is ten times the downtime. That is when timeouts, fallbacks and asynchronous steps matter more than another replica.",
};
