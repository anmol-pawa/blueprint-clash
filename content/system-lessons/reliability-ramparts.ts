import { availabilityParallel } from "@/lib/estimation";
import { anySlow } from "@/lib/estimation/latency";
import { printCurve, type SystemLesson } from "@/lib/lessons/system";
import { threadPool } from "@/lib/sim/bulkhead";
import { CircuitBreaker, windowTrips } from "@/lib/sim/circuitBreaker";
import { availabilityOf, capacityToSurvive, yearlyDowntime, type SpareSpec } from "@/lib/sim/failover";
import { layeredAttempts, safeRate, stormRecovery } from "@/lib/sim/retries";
import { simulateStorm, type StormRun } from "@/lib/sim/retryStorm";

/**
 * Reliability Ramparts lessons (CURRICULUM H11). Original wording. Every figure and every number in the text that a model can
 * produce comes from a solver; `tests/reliability-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const share = (v: number) => (v > 0.9995 ? "100 %" : `${Number((100 * v).toPrecision(2))} %`);

// ---- A slow dependency -------------------------------------------------------------------------------------
const THREADS = 200, PAGES = 300, WITH = 90, FAST = 0.05, DEFAULT = 30, CHOSEN = 0.5, BULKHEAD = 60;
/** The other service hangs: each call to it holds a thread until the timeout. */
const hang = (timeout: number, limit?: number) => threadPool({ threads: THREADS, dependentRate: WITH, dependentSeconds: timeout, otherRate: PAGES - WITH, otherSeconds: FAST }, limit);
const TIMEOUTS = [0.5, 0.7, 1, 1.3, 1.6, 1.8, 2, 2.2, 2.5, 3, 4, 5, 7, 10, 14, 20, 30];
const OTHERS = [
  { label: "All share the threads", points: TIMEOUTS.map((t): [number, number] => [t, 100 * hang(t).otherServed]) },
  { label: `At most ${BULKHEAD} for the slow service`, points: TIMEOUTS.map((t): [number, number] => [t, 100 * hang(t, BULKHEAD).otherServed]) },
];

// ---- Retry storm -------------------------------------------------------------------------------------------
const RATE = 600, CAPACITY = 1_000, OUTAGE = 10, RETRIES = 2, BUDGET = 0.1, SHORT_QUEUE = 0.5;
const storm: StormRun = { rate: RATE, capacity: CAPACITY, timeout: 1, retries: RETRIES, outage: OUTAGE, outageAt: 5, duration: 45 };
const answered = (label: string, change: Partial<StormRun>) => ({ label, points: simulateStorm({ ...storm, ...change }).answered.map((v, t): [number, number] => [t, v]) });
const STORMS = [
  answered("2 retries", {}),
  answered("No retries", { retries: 0 }),
  answered(`2 retries, budget ${100 * BUDGET} %`, { budget: BUDGET }),
  answered("2 retries, short queue", { queueSeconds: SHORT_QUEUE }),
];
const alone = stormRecovery({ ...storm, retries: 0 });
const budgeted = stormRecovery({ ...storm, budget: BUDGET });
const layerBar = (label: string, attempts: number, note: string) => ({ label, values: [1, attempts - 1], text: `${Number(attempts.toFixed(1))}`, note });

// ---- Circuit breaker ---------------------------------------------------------------------------------------
const CALLS = 200, BAD_DAY = 0.2, LONG = 60;
const RATIOS = Array.from({ length: 36 }, (_, i) => i / 50);
const TRIPS = [10, 20, 100].map((window) => ({ label: `Last ${window} calls`, points: RATIOS.map((f): [number, number] => [100 * f, 100 * windowTrips({ window, threshold: 0.5 }, f)]) }));
const accident = windowTrips({ window: 10, threshold: 0.5 }, BAD_DAY);
const longOutage = (change: Partial<StormRun>) => simulateStorm({ ...storm, rate: CALLS, outage: LONG, duration: 5 + LONG, ...change }).attempts.slice(5).reduce((a, b) => a + b, 0);
const BREAKER = { window: 100, threshold: 0.5, openFor: 5, probes: 10 };
const outageBar = (label: string, change: Partial<StormRun>, note: string) => {
  const sent = longOutage(change);
  return { label, values: [sent], text: count(sent), note };
};
/** Plays calls through the real state machine: a window of 4, half of it bad, 5 s open, 1 test call. */
const breakerRun = (label: string, calls: { at: number; ok: boolean }[], verdict: string) => {
  const breaker = new CircuitBreaker({ window: 4, threshold: 0.5, openFor: 5, probes: 1 });
  let sent = 0;
  const stores = (now: number, call: string) => [{ name: "Breaker", value: breaker.state(now) }, { name: "Last call", value: call }, { name: "Calls sent to the service", value: String(sent) }];
  const start = stores(0, "none yet");
  const events = calls.map(({ at, ok }) => {
    const before = breaker.state(at), ticket = breaker.allow(at);
    if (ticket !== undefined) {
      sent += 1;
      breaker.record(at, ticket, ok);
    }
    const after = breaker.state(at);
    const what = ticket === undefined ? "refuses the call at once. The caller uses its fallback." : `${before === "half-open" ? "the pause is over, so this call goes through as a test. It" : "the call"} ${ok ? "succeeds" : "times out"}.`;
    const change = before === after ? "" : after === "open" ? " The breaker opens for 5 seconds." : " The breaker closes.";
    return { actor: ticket === undefined ? "Breaker" : "Caller", text: `At ${at} s: ${what}${change}`, stores: stores(at, ticket === undefined ? "refused" : ok ? "answered" : "timed out") };
  });
  return { label, start, events, verdict };
};

// ---- Failover ----------------------------------------------------------------------------------------------
const FAILURES = 4, REPAIR = 7_200, SHARED = 0.25, MINUTE = 60;
const SPARES: [string, SpareSpec, string][] = [
  ["One zone, repair it", {}, "no spare"],
  ["Start a spare by hand", { switchOver: 30 * MINUTE, switchFails: 0.1 }, "30 min, fails 1 in 10"],
  ["Spare runs, automatic switch", { switchOver: MINUTE, switchFails: 0.05 }, "1 min, fails 1 in 20"],
  ["Both zones serve", { switchOver: 10, switchFails: 0.02 }, "10 s, fails 1 in 50"],
].map(([label, spec, note]) => [label, { failures: FAILURES, repair: REPAIR, shared: SHARED, ...(spec as Partial<SpareSpec>) }, note] as [string, SpareSpec, string]);
const down = SPARES.map(([, spec]) => yearlyDowntime(spec));
const oneSide = availabilityOf(FAILURES * REPAIR);
const promised = (1 - availabilityParallel([oneSide, oneSide])) * 365 * 86_400;
const zoneBar = (zones: number) => {
  const c = 100 * capacityToSurvive(zones);
  return { label: `${zones} zones`, values: [100, c - 100], text: `${count(c)} %`, note: `each at ${count(100 / capacityToSurvive(zones))} % at the peak` };
};
const yes = (text = "yes") => ({ ok: true, text }), no = (text = "no") => ({ ok: false, text });

export const RELIABILITY_RAMPARTS_LESSONS: SystemLesson[] = [
  {
    id: "reliability-slow-dependency",
    level: "H11",
    title: "Slow is worse than down: timeouts and bulkheads",
    oneLiner: "Every call gets a timeout, and no dependency may use up all of my threads.",
    cardTopic: "H11.timeout",
    requirement: `A web server for a shop has **${THREADS} threads** and serves **${PAGES} pages per second**. A page takes ${1000 * FAST} ms and holds one thread. **${WITH} of the ${PAGES}** pages also ask a recommendation service, which normally answers within those ${1000 * FAST} ms.

One evening the recommendation service **hangs**: it accepts calls and never answers. The timeout is the default of the library, **${DEFAULT} seconds**. The shop should go on selling.`,
    predict: {
      question: `${PAGES - WITH} of the ${PAGES} pages per second do not need recommendations at all. How many of those still get through?`,
      options: [`About ${share(hang(DEFAULT).otherServed)}`, "All of them", "About 70 %", "About half"],
      explain: `The hanging calls alone would need ${WITH} x ${DEFAULT} = ${count(WITH * DEFAULT)} threads, and there are ${THREADS}. Nearly every thread waits for recommendations. A page that does not need them finds no free thread either, so both kinds fail equally often.`,
    },
    options: [
      { name: "A long timeout", how: `Keep the default of ${DEFAULT} seconds.`, gain: "No healthy call is ever cut off.", cost: "One hanging service takes the whole server down with it.", pickWhen: "The work really takes that long, few calls run at once, and nobody is waiting: a nightly export." },
      { name: "A short timeout", how: `Cut off after ${1000 * CHOSEN} ms, and show the page without recommendations.`, gain: `Hanging calls hold ${count(WITH * CHOSEN)} threads instead of ${count(WITH * DEFAULT)}.`, cost: "Some slow but healthy calls are lost.", pickWhen: "Always, for calls that a user waits for. Set it from measured answer times." },
      { name: "A bulkhead", how: `Calls to recommendations may hold at most ${BULKHEAD} threads. Whoever finds none free skips the call.`, gain: "The rest of the shop is safe, even if the timeout is wrong.", cost: "A limit for each dependency that somebody has to choose and watch. Reserved threads may stand idle.", pickWhen: "One server calls several services, and some matter less than others." },
      { name: "Do not wait at all", how: "Load the recommendations after the page, or prepare them beforehand.", gain: "The page no longer depends on that service.", cost: "One more request, or data that is a little old.", pickWhen: "The part is nice to have. It fits here, together with a timeout." },
    ],
    decidingFactor: `**How many threads can this dependency hold when it hangs?** Calls per second times the timeout (Little's law). With ${WITH} calls per second and a timeout of ${CHOSEN} s that is ${count(WITH * CHOSEN)} of ${THREADS} threads. With 2 s it would be ${count(WITH * 2)}, which leaves nothing in reserve.

Set the timeout a little above the slow end of the normal answer times, for example above the 99.9th percentile. If that gives too many threads, the timeout cannot solve it alone. Then limit the threads, or do not wait.`,
    figures: [
      {
        kind: "curve",
        title: "Pages without recommendations that still work",
        xLabel: "timeout in seconds",
        yLabel: "% served",
        xLog: true,
        yLog: false,
        xTicks: [0.5, 1, 2, 5, 10, 30].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 25, 50, 75, 100].map((at) => ({ at, label: String(at) })),
        series: OTHERS,
        ...printCurve(OTHERS, [0.5, 2, 5, 30], (v) => `${v} s`, (v) => share(v / 100)),
        caption: `The recommendation service hangs. Requests arrive at random, and a page is refused if no thread is free. A queue in front would only make people wait before they are refused. The limit of ${BULKHEAD} keeps ${THREADS - BULKHEAD} threads for everything else, which is far more than those pages need.`,
      },
      {
        kind: "bars",
        title: "Threads needed while the service hangs",
        unit: "threads on average",
        parts: ["Recommendations", "Everything else"],
        rows: [10, 5, 2, 1, 0.5].map((t) => ({ label: `Timeout ${t} s`, values: [WITH * t, (PAGES - WITH) * FAST], text: count(hang(t).threadsNeeded), note: hang(t).threadsNeeded < THREADS * 0.8 ? "fits" : hang(t).threadsNeeded < THREADS ? "too close" : `more than ${THREADS}` })),
        caption: `Calls per second times seconds. The server has ${THREADS} threads. On a normal day it needs ${count(PAGES * FAST)}, so nothing warns you beforehand.`,
      },
    ],
    atTenX: `Ten times the traffic on ten times the servers changes nothing for each server. What grows is the **number of dependencies**. If a page asks 10 services and each is late in 1 % of calls, then ${share(anySlow(10, 0.01))} of pages meet at least one late answer. With 50 services it is ${share(anySlow(50, 0.01))}.

Timeouts must then fit into each other. If the user is promised 2 seconds, a service three levels down must not wait 5. Send the remaining time along with each call, so that nobody works on a page that has been given up.`,
    interviewSignal: `Name the danger before the box is drawn: "Recommendations are optional. So 500 ms timeout, at most ${BULKHEAD} calls at once, and the page renders without them."

- **SDE II:** sets a timeout on every call and has an answer for when it fires.
- **Senior:** calculates the threads that a hanging service takes, and isolates it.
- **Staff:** sorts the dependencies into needed and optional, gives the whole request one time limit, and has the failure tested regularly.`,
    mistakes: `- Handling errors but not slowness. An error frees the thread at once. Silence does not.
- "We use async calls, so we have no threads to lose." Connections, memory and sockets run out instead. Limit the calls in progress there too.
- Making the pool bigger. With ${count(WITH * DEFAULT)} threads the server would only fail later, and hit the slow service even harder.`,
  },
  {
    id: "reliability-retry-storm",
    level: "H11",
    title: "Retry storms: the outage that outlives its cause",
    oneLiner: "Retries are for rare faults. I cap them for the whole service, so that they cannot keep an outage alive.",
    cardTopic: "H11.retry",
    requirement: `A payment service handles **${count(CAPACITY)} calls per second** and gets **${RATE}**. Callers give up after **1 second** and then try again, up to **${RETRIES} times**.

A switch fails, and the service stands still for **${OUTAGE} seconds**. Meanwhile calls pile up in its queue. Then the switch is replaced and the service runs at full speed again. Traffic is normal all the time.`,
    predict: {
      question: "When do callers get answers in time again?",
      options: ["Never, until someone steps in", `About ${count(alone)} seconds after the repair`, "At once after the repair", `About ${3 * OUTAGE} seconds after the repair`],
      explain: `Each call has turned into ${RETRIES + 1} attempts, so ${count(RATE * (RETRIES + 1))} per second arrive and ${count(CAPACITY)} are handled. The queue keeps growing. Every attempt is answered after more than a second, when its caller has gone, and that causes the next attempt. The service is fully busy and helps nobody.`,
    },
    options: [
      { name: "Backoff and jitter", how: "Wait 1, 2, 4 seconds between attempts, each time with a random part.", gain: "Bridges short faults and keeps callers from returning all at once.", cost: "Does not lower the load in a long outage: new calls keep coming, and each still makes all of its attempts, only later.", pickWhen: "Always, but never as the only protection." },
      { name: "Retry budget", how: `Each caller may add at most ${100 * BUDGET} % retries to its calls.`, gain: `Rare faults are still repaired. In an outage the load is ${1 + BUDGET} times normal, not ${RETRIES + 1} times.`, cost: "When much fails, most calls are not tried again.", pickWhen: "You control the callers. The best single measure here." },
      { name: "A short queue", how: `The service refuses at once what would wait longer than ${SHORT_QUEUE} s.`, gain: "What it accepts is still wanted when it is done. No work is wasted, whatever the callers do.", cost: "Refusing costs something too, and at extreme load even that is too much.", pickWhen: "Callers are out of your control, such as apps and partners." },
      { name: "Circuit breaker", how: "The caller stops calling for a while when most calls fail.", gain: "The service can work off its queue in peace.", cost: "Calls that might have worked are refused as well.", pickWhen: "The caller has something else to show meanwhile. The next lesson is about it." },
    ],
    decidingFactor: `**Can the service catch up while everyone retries?** It can if normal load times attempts stays below its capacity. With ${RETRIES + 1} attempts the limit is ${count(CAPACITY)} / ${RETRIES + 1} = **${count(safeRate(CAPACITY, RETRIES))} calls per second**. At ${RATE} one short fault is enough to bring it down for good. With a budget of ${100 * BUDGET} % the limit is ${count(safeRate(CAPACITY, RETRIES, BUDGET))}.

So with retries, a service that is only ${count((100 * RATE) / CAPACITY)} % busy can already be in danger, and nothing shows it until the first fault.`,
    figures: [
      {
        kind: "curve",
        title: "Calls answered in time",
        xLabel: `seconds (the service stands still from 5 to ${5 + OUTAGE})`,
        yLabel: "calls per second",
        xLog: false,
        yLog: false,
        xTicks: [0, 5, 15, 25, 35, 45].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 200, 400, 600].map((at) => ({ at, label: String(at) })),
        series: STORMS,
        ...printCurve(STORMS, [4, 10, 16, 25, 28, 35], (v) => `${v} s`, count),
        caption: `By the second in which the call began. Played call by call, with evenly spaced arrivals and no backoff. Without retries the queue is short enough again ${alone.toFixed(1)} s after the repair, and with the budget after ${budgeted.toFixed(1)} s. With the short queue, calls from the last two seconds of the outage are already saved by their retries. With 2 retries the line stays at zero.`,
      },
      {
        kind: "bars",
        title: "Attempts that reach a dead service, per user request",
        unit: "attempts",
        parts: ["First attempt", "Added by retries"],
        rows: [
          layerBar("1 caller, 3 attempts", layeredAttempts(3, 1), "3"),
          layerBar("2 layers, 3 each", layeredAttempts(3, 2), "3 x 3"),
          layerBar("3 layers, 3 each", layeredAttempts(3, 3), "3 x 3 x 3"),
          layerBar(`3 layers, ${100 * BUDGET} % budget each`, layeredAttempts(1 + BUDGET, 3), "1.1 x 1.1 x 1.1"),
        ],
        caption: "Three services in a row call a fourth one that is down. If each of them tries three times, the attempts multiply. Let one layer do the retries, or give each a budget.",
      },
    ],
    atTenX: `If traffic and capacity both grow tenfold, the picture stays the same, because only their ratio counts. What gets worse is the depth. Every new layer between the user and the payment service multiplies the attempts once more.

You also need a plan for coming back. Service and queue may be healthy again, and still ${count(10 * RATE)} calls per second plus all the waiting apps arrive in the first second. Empty the queue, let in a small share of the traffic first, and raise it step by step. Practise this before you need it.`,
    interviewSignal: `Do the multiplication aloud: "${RATE} times three attempts is ${count(RATE * (RETRIES + 1))}, and we handle ${count(CAPACITY)}. So after any hiccup we would not come back. I cap retries at ten percent."

- **SDE II:** retries only what is safe to repeat, with backoff, jitter and a limit.
- **Senior:** calculates the load with retries, and knows that backoff alone does not lower it.
- **Staff:** sees that the system has two stable states, healthy and stuck, and makes sure there is a way back: refuse early, shed load, restart in steps.`,
    mistakes: `- Looking for the fault that is still there. The cause can be long gone, and the retries keep the outage going.
- Retrying in the app, the gateway, the service and the database driver. Each of them seemed harmless.
- Retrying a write without an idempotency key. The first attempt may have worked, only the answer came too late.`,
  },
  {
    id: "reliability-breaker",
    level: "H11",
    title: "Circuit breakers: stop asking for a while",
    oneLiner: "When most calls fail, the caller stops sending them, uses a fallback, and tests now and then whether the service is back.",
    cardTopic: "H11.breaker",
    requirement: `A travel site asks an airline for live prices, **${CALLS} times per second** in total. The airline's system fails completely for about a minute, a few times a month. On bad days it also fails **${100 * BAD_DAY} %** of all calls at random.

The site has prices from the last hour, which it may show with a note. Nobody should stare at a spinner while the airline is down.`,
    predict: {
      question: `A breaker opens when at least half of the last 10 calls failed. It is a bad day, ${100 * BAD_DAY} % of calls fail at random. What does the breaker do?`,
      options: ["It soon opens by accident, within seconds", `It stays closed, as ${100 * BAD_DAY} % is far below half`, "It opens only if ten calls in a row fail", "It switches to half-open and stays there"],
      explain: `Among only 10 calls, 5 failures happen by chance in ${share(accident)} of windows. That sounds rare, but with ${CALLS} calls per second a new window is complete 20 times per second. The breaker then cuts off a service that answers ${100 * (1 - BAD_DAY)} % of calls. With the last 100 calls this practically never happens.`,
    },
    options: [
      { name: "Only a timeout", how: "Every call is tried and cut off after a second.", gain: "Simple. Every call that can succeed does.", cost: "During the outage every user waits a full second for nothing, and the airline is hit as hard as ever.", pickWhen: "Failures are rare and short, and there is no fallback anyway." },
      { name: "Breaker in each instance", how: "Every server of the site counts its own calls and decides for itself.", gain: "No shared state, so nothing new can fail.", cost: "Each server has to find out for itself. With few calls per server that takes a while.", pickWhen: "Each server makes enough calls to judge quickly. The usual choice, and it fits here." },
      { name: "Shared breaker", how: "All servers read one common state, for example from a cache.", gain: "All react together, also those with few calls.", cost: "A mistake cuts off everyone at once, and the shared state can fail as well.", pickWhen: "Many servers with few calls each, and a dependency that is fully up or fully down." },
      { name: "Throttle by success", how: "Send only a part of the calls. The part shrinks as failures rise and grows with successes.", gain: "No hard on and off. A service that is half alive gets half the load.", cost: "Harder to explain and to watch than three states.", pickWhen: "The dependency is often overloaded rather than down." },
    ],
    decidingFactor: `**What do you show while it is open?** If there is a good fallback, open early. If there is none, an open breaker turns ${100 * BAD_DAY} % failures into 100 %, so open late or not at all.

Then choose the numbers. The window must be big enough that chance does not decide, and small enough to fill quickly: 100 calls here take half a second. The pause must be long enough for the service to recover, and short enough that nobody misses it: some seconds.`,
    figures: [
      {
        kind: "race",
        title: "Step through the states",
        runs: [
          breakerRun("The service comes back", [{ at: 1, ok: true }, { at: 2, ok: true }, { at: 3, ok: false }, { at: 4, ok: false }, { at: 5, ok: false }, { at: 7, ok: false }, { at: 9, ok: true }, { at: 10, ok: true }], "Two calls were refused at once instead of waiting for a timeout. A single test call was enough to notice that the service is back."),
          breakerRun("Still down", [{ at: 1, ok: false }, { at: 2, ok: false }, { at: 3, ok: false }, { at: 4, ok: false }, { at: 6, ok: false }, { at: 9, ok: false }, { at: 11, ok: false }, { at: 14, ok: true }], "Each failed test costs one timeout, and the pause starts again. The service sees one call every 5 seconds instead of all of them."),
        ],
        caption: "A small breaker, played by the same code as the figures below: it judges the last 4 calls, opens at 2 failures, stays open for 5 seconds and closes after 1 good test call. Time runs in steps, and a call is counted as soon as it ends.",
      },
      {
        kind: "curve",
        title: "How often does chance open the breaker?",
        xLabel: "% of calls that fail at random",
        yLabel: "% of windows",
        xLog: false,
        yLog: false,
        xTicks: [0, 10, 20, 30, 40, 50, 60, 70].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 25, 50, 75, 100].map((at) => ({ at, label: String(at) })),
        series: TRIPS,
        ...printCurve(TRIPS, [10, 20, 40, 50, 60], (v) => `${count(v)} %`, (v) => (v === 0 ? "0 %" : v < 0.01 ? "< 0.01 %" : share(v / 100))),
        caption: "The share of windows in which at least half of the calls failed. The more calls the breaker looks at, the closer it comes to a clean switch at 50 %. A small window reacts to luck.",
      },
      {
        kind: "bars",
        title: `Attempts sent during an outage of ${LONG} s`,
        unit: "attempts",
        parts: ["Sent for nothing"],
        rows: [
          outageBar("2 retries", {}, "each caller waits 3 s"),
          outageBar("No retries", { retries: 0 }, "each caller waits 1 s"),
          outageBar("Breaker, no retries", { retries: 0, breaker: BREAKER }, "most callers wait 0 s"),
        ],
        caption: `${CALLS} calls per second with a timeout of 1 s, and one breaker for all of them. It judges the last ${BREAKER.window} calls, stays open for ${BREAKER.openFor} s and sends ${BREAKER.probes} test calls.`,
      },
    ],
    atTenX: `With ${count(10 * CALLS)} calls per second spread over 500 servers, each server makes only 4 per second. A window of 100 calls then takes 25 seconds to fill, and by then the outage is half over. Use a window in time with a minimum number of calls, accept a smaller sample, or share the state.

With more airlines, each needs a breaker of its own. The same holds for the shards of a database or the regions of a service: **one breaker for each thing that can fail alone**.`,
    interviewSignal: `Do not stop at the name of the pattern: "It opens at 50 % of the last 100 calls, for five seconds, then ten test calls. While it is open, we show the prices from the last hour with a note."

- **SDE II:** explains the three states, and what the user sees when it is open.
- **Senior:** chooses window, limit and pause with reasons, and counts only real failures, not a 404.
- **Staff:** asks whether the fallback can bear the load, tests it regularly, and decides who may open a breaker by hand.`,
    mistakes: `- A breaker without a fallback. Users get errors faster, which is only half of the job.
- A fallback that calls the same broken system by another route.
- No alarm when it opens. The site looks fine, and nobody notices that the prices are old.`,
  },
  {
    id: "reliability-failover",
    level: "H11",
    title: "A second copy: what redundancy really buys",
    oneLiner: "The spare covers most failures. What remains is the switch itself, and the faults that both sides share.",
    cardTopic: "H11.redundancy",
    requirement: `A booking system runs in one zone of a cloud region. It fails about **${FAILURES} times a year**, and a repair takes **${REPAIR / 3600} hours**. On top of that, about once in four years something hits every copy at once, such as a bad setting, and that also takes ${REPAIR / 3600} hours.

The customer wants **99.99 %**, which is about 53 minutes of downtime a year. Confirmed bookings must not be lost.`,
    predict: {
      question: `We add a second zone. The switch takes 1 minute, and in 1 of 20 cases it does not work and we wait for the repair. How much downtime per year is left, down from ${(down[0].total / 3600).toFixed(1)} hours?`,
      options: [`About ${count(down[2].total / 60)} minutes`, `About ${count(promised)} seconds`, `About ${count(down[2].switching / 60)} minutes`, "About 4 hours"],
      explain: `The switches themselves take ${count(down[2].switching / 60)} minutes a year. The rare switch that fails costs ${count(down[2].failedSwitch / 60)} minutes, and the faults that both zones share cost ${count(down[2].shared / 60)}. The formula for two independent copies would promise ${count(promised)} seconds, because it knows none of the three.`,
    },
    options: [
      { name: "Backup and restore", how: "Keep copies of the data elsewhere, and build the system again after a disaster.", gain: "Cheap, and the only one that also helps against deleted data.", cost: "Hours of downtime, and the data since the last backup is lost.", pickWhen: "The system can be missing for a day. As an addition, always." },
      { name: "Spare that is started when needed", how: "Data is copied all the time. Servers are started and traffic is moved after the failure.", gain: "Little to pay for in quiet times.", cost: "Tens of minutes, and people under stress. In a big outage everyone wants servers at the same time.", pickWhen: "An hour of downtime is acceptable (RTO), but losing data is not." },
      { name: "Spare that is running", how: "A second zone runs at full size, and a health check moves the traffic.", gain: "Back in a minute or so, without a person.", cost: "Pays for twice the servers. The check can also be wrong and switch without need.", pickWhen: "The data has one leader and the others follow. It nearly reaches the goal here." },
      { name: "All zones serve", how: "Traffic goes to two or three zones at all times. A failed one is taken out.", gain: "Seconds, and you know that every side works, because it is in use.", cost: "Data must be written in several zones, and each zone needs spare room.", pickWhen: "The goal is 99.99 % or more. It fits here, for the servers. The database keeps one leader with a copy in another zone." },
    ],
    decidingFactor: `**How long may it be down (RTO), and how much data may be lost (RPO)?** They are separate questions with separate prices.

- Downtime decides how ready the spare must be. For 53 minutes a year, a switch by hand is out: it alone takes ${count(down[1].switching / 60)} minutes.
- Data loss decides how it is copied. "No booking may be lost" means that a booking counts only when a second zone has it. That costs a millisecond or two within a region, and tens of milliseconds between regions.

Then look at what is left. When both zones serve, ${share(down[3].shared / down[3].total)} of the remaining downtime comes from **shared faults**. A third zone does not help there. Careful releases do.`,
    figures: [
      {
        kind: "bars",
        title: "Downtime per year",
        unit: "minutes per year",
        parts: ["Switching", "Switch failed", "Both sides hit"],
        rows: SPARES.map(([label, , note], i) => ({ label, values: [down[i].switching / 60, down[i].failedSwitch / 60, down[i].shared / 60], text: `${count(down[i].total / 60)} min`, note })),
        caption: `Averages for ${FAILURES} failures a year, ${REPAIR / 3600} hours per repair, and a shared fault every fourth year. Without a spare, every failure waits for the repair. The switching times and their success rates are assumptions for this example. Measure yours by practising the switch.`,
      },
      {
        kind: "bars",
        title: "Capacity to survive the loss of one zone",
        unit: "% of the peak load",
        parts: ["Needed at the peak", "Reserve"],
        rows: [2, 3, 4].map(zoneBar),
        caption: "The zones that are left must carry the whole peak at once. New servers take minutes to start and may not be available just then. With more zones the reserve gets cheaper.",
      },
      {
        kind: "matrix",
        title: "What does each kind of copy survive?",
        rowHeader: "Copy",
        columns: ["A server dies", "A zone fails", "A region fails", "Data deleted by mistake"],
        rows: [
          { label: "In the same zone", cells: [yes(), no(), no(), no("copied too")] },
          { label: "In another zone", cells: [yes(), yes(), no(), no("copied too")] },
          { label: "In another region", cells: [yes(), yes(), yes(), no("copied too")] },
          { label: "Backups in another region", cells: [yes("slowly"), yes("slowly"), yes("slowly"), yes("up to the last backup")] },
        ],
        caption: "The first three rows are live copies that follow every change. A backup is a state from the past, which is why it survives a mistake.",
      },
    ],
    atTenX: `At ten times the size, one hour of downtime costs ten times as much, and a second **region** becomes worth asking about. It protects against rare events and has a price every day: the data must cross long distances, and either writes wait for that or the last seconds can be lost.

Before that, cut the size of a failure. Split customers into groups with separate copies of the whole system (often called cells). A bad release or a poisonous request then hits one group and not everyone. That works on the shared faults, which no number of zones removes.`,
    interviewSignal: `Ask before you draw: "How long may it be down, and may we lose the last seconds of data?" Then: "Two zones get us from eight hours to about one. The rest is releases, so I add a canary."

- **SDE II:** finds the single points of failure and adds a second copy for each.
- **Senior:** plans the reserve for a lost zone, knows RTO and RPO, and practises the switch.
- **Staff:** asks which faults the copies share, limits how many users one mistake can reach, and weighs a second region against its daily price.`,
    mistakes: `- Multiplying availabilities as if copies failed independently. They share code, settings and people.
- Two zones that each run at 80 %. After a failure, the one that is left gets 160 %.
- A spare that was never used. Its first test is then the real failure.`,
  },
];
