import { printCurve, type MatrixFigure, type RaceFigure, type SystemLesson } from "@/lib/lessons/system";
import { budgetSpent, burnRate, clearsAfter, falseAlarm, firesAfter, type AlarmRule } from "@/lib/sim/alerting";
import { averagedQuantile, fleetQuantile, groupQuantile, metricBytesPerDay, possibleSeries, recordBytesPerDay, touchedSeries, type ServerGroup } from "@/lib/sim/telemetry";
import { exploreTenants, type TenantDesign, type TenantMistake, type TenantStep } from "@/lib/sim/tenants";
import { chanceToSee, completeIfIndependent, tailBuffer, tailKept } from "@/lib/sim/traceSampling";
import { formatLatency } from "@/lib/estimation/latency";
import { pct, size } from "../forge/shared";

/**
 * Observatory and Security Gate lessons (CURRICULUM H12). Original wording. Every figure and every number in the text that
 * a model can produce comes from a solver; `tests/observatory-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const two = (v: number) => Number(v.toPrecision(2));
const share = (v: number) => (v > 0 && v < 0.0001 ? "under 0.01 %" : v > 0.99 && v < 1 ? "over 99 %" : pct(two(v)));
const bytes = (v: number) => size(two(v)).replace(/(\.\d)0 /, "$1 ");
const MINUTE = 60, HOUR = 3_600, DAY = 86_400;
/** "52 s", "43 min", "3.6 h", "3 days". */
const span = (s: number) => {
  const [unit, name] = s < 100 ? [1, "s"] : s < 100 * MINUTE ? [MINUTE, "min"] : s < 48 * HOUR ? [HOUR, "h"] : [DAY, "days"];
  return `${two(s / (unit as number))} ${name}`;
};

// ---- Alarms ------------------------------------------------------------------------------------------------
const TARGET = 0.999, PERIOD = 30 * DAY;
const NAIVE: AlarmRule = { window: 5 * MINUTE, burn: 1 };
const FAST: AlarmRule = { window: HOUR, burn: 14.4, short: 5 * MINUTE };
const MEDIUM: AlarmRule = { window: 6 * HOUR, burn: 6, short: 30 * MINUTE };
const SLOW: AlarmRule = { window: 3 * DAY, burn: 1, short: 6 * HOUR };
const allThree = (errors: number) => Math.min(...[FAST, MEDIUM, SLOW].map((r) => firesAfter(r, TARGET, errors)));
const INCIDENTS = [
  { label: "A blip: 5 % fail for 1 minute", errors: 0.05, length: MINUTE },
  { label: "All requests fail for 1 hour", errors: 1, length: HOUR },
  { label: "1 % fail for 24 hours", errors: 0.01, length: DAY },
  { label: "0.3 % fail for 10 days", errors: 0.003, length: 10 * DAY },
].map((i) => ({ ...i, spent: budgetSpent(TARGET, PERIOD, i.errors, i.length) }));
/** An incident is worth a human's time here if it costs a fiftieth of the budget. */
const MATTERS = 0.02;
const alarmCell = (after: number, i: (typeof INCIDENTS)[number]) => {
  const fired = after <= i.length;
  return { ok: fired === i.spent >= MATTERS, text: fired ? `after ${after < 1 ? formatLatency(after) : span(after)}` : "silent" };
};
const ERROR_SHARES = Array.from({ length: 91 }, (_, i) => 10 ** (i / 30 - 1)); // 0.1 % to 100 %
const ALARMS = ([
  ["Budget is gone", (e: number) => PERIOD / burnRate(TARGET, e)],
  ["Three rules together", allThree],
  ["Over 0.1 % in 5 min", (e: number) => firesAfter(NAIVE, TARGET, e)],
] as const).map(([label, f]) => ({ label, points: ERROR_SHARES.map((p): [number, number] => [p, f(Math.min(1, Math.max(0.001, p / 100)))]) }));
const QUIET_REQUESTS = 300, QUIET_ERRORS = 0.0002;
const onePercent = INCIDENTS[2];

// ---- Metrics, logs, traces ---------------------------------------------------------------------------------
const RATE = 2_000, SERVERS = 40, ROUTES = 30, STATUS = 5, BUCKETS = 12, INTERVAL = 15, VALUE_BYTES = 2, LINE = 500, SPANS = 8, CUSTOMERS = 100_000, SERIES_KB = 4;
const LABELS = [SERVERS, ROUTES, STATUS];
const series = possibleSeries([...LABELS, BUCKETS]);
/** Label sets touched in one hour, times the buckets of the histogram, which all exist once the set does. */
const withCustomers = (customers: number, rate = RATE) => touchedSeries(possibleSeries([...LABELS, customers]), rate * HOUR) * BUCKETS;
const exploded = withCustomers(CUSTOMERS);
const VOLUMES: [string, number, string][] = [
  ["Metrics", metricBytesPerDay(series, INTERVAL, VALUE_BYTES), `${count(series)} series`],
  ["Metrics with a customer label", metricBytesPerDay(exploded, INTERVAL, VALUE_BYTES), `${count(two(exploded / 1e6))} million series`],
  ["Logs, one line per request", recordBytesPerDay(RATE, 1, LINE), "Every request can be found"],
  ["Traces, all of them", recordBytesPerDay(RATE, SPANS, LINE), `${SPANS} spans per request`],
  ["Traces, 1 % of them", 0.01 * recordBytesPerDay(RATE, SPANS, LINE), "See the next lesson"],
];
const CUSTOMER_GRID = Array.from({ length: 61 }, (_, i) => Math.round(10 ** (i / 10)));
const uniqueCustomers = [...new Set(CUSTOMER_GRID)];
const SERIES_CURVE = ([
  ["With a customer label", (c: number) => withCustomers(c)],
  ["Without", () => series],
] as const).map(([label, f]) => ({ label, points: uniqueCustomers.map((c): [number, number] => [c, f(c)]) }));
const SLOW_SERVERS = 2;
const FLEET: ServerGroup[] = [{ share: (SERVERS - SLOW_SERVERS) / SERVERS, mean: 0.02 }, { share: SLOW_SERVERS / SERVERS, mean: 0.4 }];
const trueP99 = fleetQuantile(FLEET, 0.99), shownP99 = averagedQuantile(FLEET, 0.99);

// ---- Traces ------------------------------------------------------------------------------------------------
const FAILING_PER_HOUR = 20, HEAD = 0.01, FAILING = 0.005, WAIT = 30;
const tail = tailKept(FAILING, HEAD);
const allTraces = recordBytesPerDay(RATE, SPANS, LINE);
const buffer = (rate: number) => tailBuffer({ requestsPerSecond: rate, spans: SPANS, bytesPerSpan: LINE, wait: WAIT });
const EVENTS = [...new Set(Array.from({ length: 61 }, (_, i) => Math.round(10 ** (i / 20))).concat(20, 100))].sort((a, b) => a - b); // 1 to 1,000
const SEEN = ([["Keep 0.1 % at the start", 0.001], ["Keep 1 % at the start", 0.01], ["Keep 10 % at the start", 0.1], ["Decide at the end", 1]] as const)
  .map(([label, keep]) => ({ label, points: EVENTS.map((n): [number, number] => [n, 100 * chanceToSee(n, keep)]) }));

// ---- Customers apart ---------------------------------------------------------------------------------------
const TENANTS = 2_000, POOL = 5, MIGRATION = 30;
const DESIGNS: [string, TenantDesign][] = [["Filter in each query", "filter"], ["Policy, setting stays", "policy-session"], ["Policy, setting per transaction", "policy-transaction"], ["Database per customer", "database"]];
const MISTAKES: [string, TenantMistake][] = [["None", "none"], ["A query forgets the filter", "no-filter"], ["A code path does not know the customer", "no-tenant"], ["A cache key lacks the customer", "cache-key"]];
const tenantMatrix: MatrixFigure["rows"] = MISTAKES.map(([label, m]) => ({
  label,
  cells: DESIGNS.map(([, d]) => {
    const leak = exploreTenants(d, m).leak;
    return leak ? { ok: false, text: leak.length === 1 ? "leaks at once" : `leaks at request ${leak.length}` } : { ok: true, text: "no leak" };
  }),
}));
const tenantRun = (label: string, steps: TenantStep[], verdict: string, isolated: boolean): RaceFigure["runs"][number] => {
  const stores = (setting: string, cached: readonly string[], shown: string, bad: boolean) => [
    ...(isolated ? [] : [{ name: "Setting of the connection", value: setting }]),
    { name: "Keys in the cache", value: cached.length ? cached.join(", ") : "none" },
    { name: "Shown to the customer", value: shown, bad },
  ];
  return {
    label,
    start: stores("none", [], "nothing yet", false),
    events: steps.map((s) => {
      const { by, order } = s.request, bad = s.shown !== undefined && s.shown !== by;
      const how = s.from === "cache" ? "The cache has the answer." : s.from === "refused" ? "No database was chosen, so the call fails." : s.shown ? "The database returns the row." : "The database returns no row.";
      const what = by === order ? "asks for their own order" : `sends the number of ${order}'s order`;
      return { actor: `Customer ${by}`, text: `${s.request.faulty ? "The code with the mistake runs. " : ""}${by} ${what}. ${how}`, stores: stores(s.setting ?? "none", s.cached, s.shown ? `the order of ${s.shown}` : "nothing", bad) };
    }),
    verdict,
  };
};

export const OBSERVATORY_GATE_LESSONS: SystemLesson[] = [
  {
    id: "observe-alerts",
    level: "H12",
    title: "When should the phone ring at night?",
    oneLiner: "I alert on how fast the error budget burns, over a long and a short window, and not on causes such as CPU.",
    cardTopic: "H12.alerts",
    requirement: `A payment API promises that **${pct(TARGET)}** of its requests succeed over 30 days. So **${pct(two(1 - TARGET))}** may fail: that is the error budget.

The alarm today: "more than ${pct(two(1 - TARGET))} of the requests failed in the last 5 minutes". It rings several times a week. Most of the time, all is well again before anybody has opened the laptop. People have begun to ignore it.`,
    predict: {
      question: `From now on, ${pct(onePercent.errors)} of all requests fail. The target is ${pct(TARGET)} over 30 days. When is the whole budget gone?`,
      options: [`After about ${span(PERIOD / burnRate(TARGET, onePercent.errors))}`, "After about 30 days", "After about 7 hours", "At once"],
      explain: `Failures come ${two(burnRate(TARGET, onePercent.errors))} times as fast as allowed, so the budget for 30 days lasts a tenth of that. This factor is called the burn rate. It says how urgent an incident is.`,
    },
    options: [
      { name: "Alert on causes", how: "Ring if the CPU is over 80 %, a disk is slow or a server restarts.", gain: "Easy to set up, and points at a machine.", cost: "Rings when no user suffers, and stays silent for every cause that nobody thought of.", pickWhen: "For what will surely break later, such as a disk that fills up. As a ticket, not a call." },
      { name: "Alert on the error share", how: "Ring if more than the allowed share failed in the last minutes.", gain: "Rings within seconds, and only if users really are affected.", cost: "A blip that costs nothing rings just like an outage.", pickWhen: "Hardly ever by itself. The limit has no link to what you promised." },
      { name: "Alert on the burn rate", how: `Ring if the last hour burned the budget ${FAST.burn} times too fast. That is ${share(budgetSpent(TARGET, PERIOD, FAST.burn * (1 - TARGET), FAST.window))} of the month's budget.`, gain: "Each alarm has cost a known part of the promise.", cost: `Silent for ever if fewer than ${pct(FAST.burn * (1 - TARGET))} fail.`, pickWhen: "As the first of several rules." },
      { name: "Several windows", how: "One hour and six hours call somebody. Three days open a ticket. Each has a short window that must agree.", gain: "Outages ring within a minute, and slow leaks are found too.", cost: "More rules to explain, and it needs enough traffic to measure a share.", pickWhen: "The service has a target and people on call. It fits here." },
    ],
    decidingFactor: `**How much of the promise is lost if nobody gets up?** Wake somebody for what cannot wait until the morning. Open a ticket for what can. Everything else is a line on a dashboard.

The short window ends the alarm. After one hour in which everything fails, the last hour still looks bad for ${span(clearsAfter({ window: FAST.window, burn: FAST.burn }, TARGET, 1, HOUR)!)}. With the 5-minute window beside it, the alarm stops after ${span(clearsAfter(FAST, TARGET, 1, HOUR)!)}.`,
    figures: [
      {
        kind: "matrix",
        title: "Which rule notices which incident?",
        rowHeader: "Incident",
        columns: ["Over 0.1 % in 5 min", `1 h, ${FAST.burn} times`, `6 h, ${MEDIUM.burn} times`, `3 days, ${SLOW.burn} time`, "The last three together"],
        rows: INCIDENTS.map((i) => ({ label: `${i.label} (${i.spent > 1.001 ? "more than all" : i.spent > 0.999 ? "all" : share(i.spent)} of the budget)`, cells: [...[NAIVE, FAST, MEDIUM, SLOW].map((r) => firesAfter(r, TARGET, i.errors)), allThree(i.errors)].map((t) => alarmCell(t, i)) })),
        caption: `A tick means: rings for an incident that costs ${pct(MATTERS)} of the budget or more, or stays silent for a smaller one. The limit of ${pct(MATTERS)} is a choice. Traffic is steady and nothing fails before.`,
      },
      {
        kind: "curve",
        title: "From the first failure to the alarm",
        xLabel: "share of requests that fail",
        yLabel: "time",
        xLog: true,
        yLog: true,
        xTicks: [0.1, 1, 10, 100].map((v) => ({ at: v, label: `${v} %` })),
        yTicks: [[0.1, "0.1 s"], [MINUTE, "1 min"], [HOUR, "1 h"], [DAY, "1 day"], [PERIOD, "30 d"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        series: ALARMS,
        ...printCurve(ALARMS, [0.1, 1, 10, 100], (p) => `${two(p)} %`, (v) => (v < 1 ? formatLatency(two(v)) : span(v))),
        caption: "The three rules ring late for small problems and early for large ones, always well before the budget is gone. The steps are where a faster rule takes over.",
      },
    ],
    atTenX: `More traffic makes the shares more precise, and the rules stay the same. The trouble is at the other end. A service with one request per second sees ${QUIET_REQUESTS} in 5 minutes. One failure is already ${share(1 / QUIET_REQUESTS)}, and over the old limit. If ${pct(QUIET_ERRORS)} fail by accident, which is well within the target, the old alarm rings in **${share(falseAlarm(QUIET_REQUESTS, QUIET_ERRORS, 1 - TARGET))}** of all such windows.

For small services, use longer windows, add artificial test requests, or watch several services as one.

With ten times the **teams**, agree on one set of rules and let each team set only its target.`,
    interviewSignal: `Start from the promise: "Our target is 99.9 %. I page if we burn a fiftieth of the month's budget within an hour, and open a ticket for slow leaks. CPU goes on the dashboard."

- **SDE II:** alerts on errors and response times that users feel, and can say what the error budget is.
- **Senior:** uses burn rates with more than one window, and links each alarm to a page that says what to do first.
- **Staff:** sets targets with the business, and says what happens when the budget is gone: releases stop until it recovers.`,
    mistakes: `- Alarms that need no action. Each one teaches people to ignore the next.
- Counting only errors. An answer after 30 seconds is a failure for the user, so put slow answers into the target too.
- Measuring only inside the service. If the balancer in front of it is down, the service sees no errors at all.`,
    furtherReading: "The Site Reliability Workbook has a chapter on alerting on service level objectives. The three windows here follow its suggestion.",
  },
  {
    id: "observe-signals",
    level: "H12",
    title: "Metric, log or trace?",
    oneLiner: "Metrics say that something is wrong, traces say where, logs say why. Labels with many values go into the last two.",
    cardTopic: "H12.signals",
    requirement: `A shop has **${SERVERS} servers** and **${count(RATE)} requests per second**. Its response times are a histogram with **${BUCKETS} buckets**, split by server, ${ROUTES} routes and ${STATUS} kinds of status.

A large customer complains about slow pages. A colleague suggests a small change: add the **customer id** as a label. There are **${count(CUSTOMERS)} customers**.`,
    predict: {
      question: `Today there are ${count(series)} time series. How many are active within an hour once each one also carries the customer id?`,
      options: [`About ${count(two(exploded / 1e6))} million`, `About ${count(series + CUSTOMERS)}`, `About ${count(2 * series)}`, "Still the same number"],
      explain: `Labels multiply. Nearly every request of the hour hits a combination that nobody has seen before, and each new combination brings ${BUCKETS} buckets. At an assumed ${SERIES_KB} KB of memory per active series, that is ${bytes(exploded * SERIES_KB * 1_000)} instead of ${bytes(series * SERIES_KB * 1_000)}.`,
    },
    options: [
      { name: "Metrics", how: "Count and add up in the server. Store one number per series every few seconds.", gain: "Small, fast to query, kept for years. The volume does not grow with the traffic.", cost: "Single requests are lost. Each label multiplies the series.", pickWhen: "For dashboards and alarms: how many, how often, how slow." },
      { name: "Logs", how: "One record per event, with named fields such as customer, route and request id.", gain: "Any field, any number of values. You can ask questions that you did not foresee.", cost: "Grows with every request. Searching a lot of it is slow or expensive.", pickWhen: "For the reason behind a single failure, and for questions about one customer. It fits here." },
      { name: "Traces", how: "Each request carries an id through all services. Each step reports its start and its length.", gain: "Shows which of many services took the time, and what waited for what.", cost: "Several records per request, and every service has to pass the id on.", pickWhen: "A request passes through more than two or three services." },
      { name: "Examples on metrics", how: "Each bucket of the histogram also keeps the id of one request that fell into it.", gain: "One click from a peak in the chart to a trace that explains it.", cost: "Needs support in all the tools, and shows only a few requests.", pickWhen: "You have metrics and traces already." },
    ],
    decidingFactor: `**How many different values can the field have?** A handful, such as route or status: a label on a metric. Without limit, such as customer, order or address: a field in a log or a trace.

If a few large customers matter, give only those a label, and put all the others under "other". That is ${11} values and not ${count(CUSTOMERS)} if you name ten.`,
    figures: [
      {
        kind: "bars",
        title: "Written per day",
        unit: "gigabytes",
        parts: ["Data"],
        rows: VOLUMES.map(([label, v, note]) => ({ label, values: [v / 1e9], text: bytes(v), note })),
        caption: `Assumed sizes: ${VALUE_BYTES} bytes per stored value, one value every ${INTERVAL} s, and ${LINE} bytes per log line or span. Real sizes vary with the product and with compression.`,
      },
      {
        kind: "curve",
        title: "What one more label does",
        xLabel: "customers",
        yLabel: "active series in an hour",
        xLog: true,
        yLog: true,
        xTicks: [[1, "1"], [100, "100"], [1e4, "10k"], [1e6, "1M"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        yTicks: [[1e4, "10k"], [1e5, "100k"], [1e6, "1M"], [1e7, "10M"], [1e8, "100M"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        series: SERIES_CURVE,
        ...printCurve(SERIES_CURVE, [1, 100, 10_000, 1_000_000], count, (v) => count(two(v))),
        caption: "The line flattens when each request makes its own series. Then the metric has become an expensive log. All combinations are taken to be equally likely. Real traffic is uneven and touches fewer.",
      },
      {
        kind: "bars",
        title: `${SLOW_SERVERS} of ${SERVERS} servers are slow: which p99 does the dashboard show?`,
        unit: "seconds",
        parts: ["p99"],
        rows: [
          { label: "A healthy server", values: [groupQuantile(FLEET[0], 0.99)], text: formatLatency(two(groupQuantile(FLEET[0], 0.99))) },
          { label: "Average of all servers' p99", values: [shownP99], text: formatLatency(two(shownP99)), note: "No request and no user stands behind this number" },
          { label: "p99 of all requests", values: [trueP99], text: formatLatency(two(trueP99)), note: "From the histograms, added up first" },
        ],
        caption: `Mean response times of ${formatLatency(FLEET[0].mean)} and ${formatLatency(FLEET[1].mean)}, spread exponentially, with equal traffic to each server. Percentiles cannot be averaged. The buckets of histograms can be added up, and that is why they are worth ${BUCKETS} series each.`,
      },
    ],
    atTenX: `With ten times the requests on the same servers, the metrics stay at ${bytes(metricBytesPerDay(series, INTERVAL, VALUE_BYTES))} per day. Logs grow to **${bytes(recordBytesPerDay(10 * RATE, 1, LINE))}** and full traces to **${bytes(recordBytesPerDay(10 * RATE, SPANS, LINE))}** per day.

So decide what to keep: all errors, all slow requests, a sample of the rest. Keep a few days where searching is fast, and the rest in cheap storage. Never sample what you need as proof, such as audit logs.`,
    interviewSignal: `Name all three with their jobs: "A metric rings the alarm, a trace shows which service is slow, and the logs of that request say why. They share a request id."

- **SDE II:** writes logs with named fields and a request id, and knows rate, errors and duration as the first three charts.
- **Senior:** estimates the number of series before adding a label, and does not average percentiles.
- **Staff:** treats the cost of watching as a part of the design, with rules for what is kept, for how long, and who may read it.`,
    mistakes: `- Ids, addresses or error texts as labels. The bill or the metrics server tells you about it.
- Personal data and passwords in logs. They are copied to many places and are hard to delete.
- A mean response time as the only number. A few very slow requests disappear in it.`,
  },
  {
    id: "observe-traces",
    level: "H12",
    title: "Which traces are worth keeping?",
    oneLiner: "Decide at the start if any sample will do, and at the end if I must have the failures.",
    cardTopic: "H12.signals",
    requirement: `An order passes through **${SPANS} steps** in several services, at **${count(RATE)} requests per second**. To keep every trace would be ${bytes(allTraces)} per day, so the team keeps **${pct(HEAD)}**, chosen at the first service.

About **${FAILING_PER_HOUR} requests per hour** fail in a strange way. Support has the complaints, but no trace of such a request can be found.`,
    predict: {
      question: `${FAILING_PER_HOUR} requests fail in an hour, and ${pct(HEAD)} of all traces are kept at random. How likely is it that at least one of the failures was kept?`,
      options: [`About ${share(chanceToSee(FAILING_PER_HOUR, HEAD))}`, "About 1 %", "About 63 %", "Nearly certain"],
      explain: `Each failure is missed with 99 %, and all ${FAILING_PER_HOUR} are missed with 0.99 to the power of ${FAILING_PER_HOUR}. The draw at the start cannot know that a request will fail.`,
    },
    options: [
      { name: "Keep everything", how: "Every span is sent and stored.", gain: "Every question has an answer.", cost: `${bytes(allTraces)} per day here, often more than the data of the business itself.`, pickWhen: "Traffic is low, or for a single customer during an investigation." },
      { name: "Decide at the start", how: "The first service draws a lot, and passes the decision on with the request.", gain: "Cheap and without state. Requests that lose cost almost nothing.", cost: "Rare failures are mostly missed.", pickWhen: "You want to know how requests usually behave." },
      { name: "Decide at the end", how: `Collectors hold all spans for about ${WAIT} s. Then they keep failures, slow requests, and a sample of the rest.`, gain: "Every failure is there.", cost: `All spans travel to the collectors, and those of one request must reach the same one. They hold ${bytes(buffer(RATE))} here.`, pickWhen: "Rare failures matter. It fits here." },
      { name: "Keep on request", how: "A header or a flag for one customer turns tracing on.", gain: "Full detail for exactly the case at hand.", cost: "Only helps if the problem comes again. The switch must not be open to everybody.", pickWhen: "In addition, for support." },
    ],
    decidingFactor: `**Are you looking for the usual or for the rare?** For the usual, a small sample is as good as all the data. For the rare, you must look at the result before you throw anything away.

If ${pct(FAILING)} of the requests fail or are slow, deciding at the end keeps those and ${pct(HEAD)} of the rest: ${share(tail)} of all traces, or **${bytes(tail * allTraces)} per day** instead of ${bytes(HEAD * allTraces)}. The storage is cheap. The price is the traffic to the collectors and the memory in them.`,
    figures: [
      {
        kind: "curve",
        title: "The chance to have at least one trace of a failure",
        xLabel: "requests that fail this way",
        yLabel: "chance",
        xLog: true,
        yLog: false,
        xTicks: [1, 10, 100, 1000].map((v) => ({ at: v, label: count(v) })),
        yTicks: [0, 25, 50, 75, 100].map((v) => ({ at: v, label: `${v} %` })),
        series: SEEN,
        ...printCurve(SEEN, [1, 20, 100, 1000], count, (v) => share(v / 100)),
        caption: "Traces are kept at random and independently. Deciding at the end finds the failures only if the services mark them: an error that is answered with status 200 looks like a success.",
      },
      {
        kind: "bars",
        title: "Stored per day",
        unit: "gigabytes",
        parts: ["Failed or slow", "All others"],
        rows: ([["Keep everything", 1, 1], [`Keep ${pct(HEAD)} at the start`, HEAD, HEAD], [`Decide at the end`, 1, HEAD]] as const).map(([label, bad, rest]) => {
          const values = [bad * FAILING, rest * (1 - FAILING)].map((s) => (s * allTraces) / 1e9);
          return { label, values, text: bytes((values[0] + values[1]) * 1e9) };
        }),
        caption: `${pct(FAILING)} of the requests fail or are slow (assumed), with ${SPANS} spans of ${LINE} bytes each.`,
      },
    ],
    atTenX: `At ${count(10 * RATE)} requests per second, the collectors take in ${count(10 * RATE * SPANS)} spans per second and hold ${bytes(buffer(10 * RATE))} at any time. Several machines share that, with a layer in front that sends all spans with the same trace id to the same machine. If such a machine dies, the traces that it held are lost. That is acceptable for traces.

Combine both ways then: draw a lot at the start for the busiest and dullest routes, and decide at the end for payments and orders.`,
    interviewSignal: `Say what the sample cannot show: "One percent at the start is fine for typical latency. It misses most rare failures, so I decide at the end for the order path."

- **SDE II:** knows that a trace is a tree of spans with one id, passed on in a header.
- **Senior:** chooses between the start and the end with numbers, and does not forget queues: the id must travel in the message too.
- **Staff:** computes rates from metrics and not from sampled traces, and plans what the collectors do when they are overloaded: drop, and never slow down the order.`,
    mistakes: `- Each service draws its own lot. With ${SPANS} services that keep ${pct(0.1)} each, ${share(completeIfIndependent(SPANS, 0.1))} of the traces are complete. Only the first may decide.
- Counting failures in a sample that prefers failures. The share looks far too high.
- Losing the id at a queue or a background job. The trace ends there, and the slow part is behind it.`,
  },
  {
    id: "security-tenants",
    level: "H12",
    title: "How do I keep customers out of each other's data?",
    oneLiner: "The customer comes from the login and never from the request, and the database checks it a second time.",
    cardTopic: "H12.access",
    requirement: `An invoicing product serves **${count(TENANTS)} companies**. All share the same tables, and each row has a column \`company_id\`. Several hundred queries in the code have to filter by it.

**${SERVERS} servers** share the work, each with a pool of ${POOL} connections. One leaked invoice could cost the largest customers. The team wants a design in which **one forgotten line** is not enough for that.`,
    predict: {
      question: "One of the queries forgets its filter on the company. All tests pass, because the test database has a single company. What stops the leak in production?",
      options: ["A policy in the database that checks every row", "Encryption of the connections and of the disks", "The login, since only known users get in", "A random invoice number instead of 1, 2, 3"],
      explain: "The user is logged in and may ask, and the program decrypts for whoever asks it. Random numbers only make guessing harder, and a list without a filter shows everything anyway. Only a second check on each row helps.",
    },
    options: [
      { name: "Filter in each query", how: "Shared tables, and each query names the company from the login. Best added in one place in the code.", gain: "Simple and cheap. Any database can do it.", cost: "One forgotten filter is a leak.", pickWhen: "As the base of every design with shared tables." },
      { name: "Policy in the database", how: "Row-level security: the program tells the database for whom it works, and the database hides all other rows.", gain: "A forgotten filter returns too little and not too much.", cost: "Each transaction has to set the company. The program's database user must not own the tables or skip policies.", pickWhen: "Shared tables with sensitive data. It fits here." },
      { name: "Database per customer", how: "Each company has a database of its own. The program picks it from the login.", gain: "Separate backups, keys and restores. One heavy customer slows down fewer others.", cost: `Up to ${count(TENANTS * SERVERS * POOL)} pooled connections instead of ${count(SERVERS * POOL)}. A change of ${MIGRATION} s per database takes ${span(TENANTS * MIGRATION)} one after another.`, pickWhen: "A few large customers, or contracts and laws that ask for it." },
      { name: "A mix", how: "Small customers share. Large ones get their own database, behind the same code.", gain: "The price of separation is paid only where somebody asks for it.", cost: "Two ways to run and to test, and a way to move a customer between them.", pickWhen: "Few customers bring most of the revenue." },
    ],
    decidingFactor: `**How many mistakes does a leak need?** With filters alone, it is one. With a policy as well, a wrong query is no longer enough. A wrong cache key still is, in every design. So build the keys in one place too, and test it.

Then ask what a customer pays for. If the contract promises separate storage, a policy does not fulfil it, however safe it is.`,
    figures: [
      {
        kind: "matrix",
        title: "One mistake in the program: does a customer see foreign data?",
        rowHeader: "Mistake",
        columns: DESIGNS.map(([label]) => label),
        rows: tenantMatrix,
        caption: "Every sequence of up to three requests by two customers was tried, over one shared connection and one cache. Without a setting, the policy shows no rows. Stolen passwords and faults in the database itself are not part of the model.",
      },
      {
        kind: "race",
        title: "Step through two leaks",
        runs: [
          tenantRun("The setting of the customer before", exploreTenants("policy-session", "no-tenant").leak!, "The connection went back to the pool with the old setting. End the setting with the transaction, and the second request finds nothing.", false),
          tenantRun("The cache in front of separate databases", exploreTenants("database", "cache-key").leak!, "The database was never asked. Every copy of the data needs the customer in its key: caches, search indexes, files and exports.", true),
        ],
        caption: "Shortest leaks that the search found. A and B are two companies.",
      },
    ],
    atTenX: `With ${count(10 * TENANTS)} companies, a database for each is out of reach for most teams: a change of ${MIGRATION} s each takes ${span(10 * TENANTS * MIGRATION)}, or a tool that runs many at once and copes with those that fail.

Shared tables go on, but the largest company now slows down the others. So limit requests per company, and split the tables by company, so that a big one can move to its own machine.`,
    interviewSignal: `Say where the company id comes from: "From the verified token, never from the address or the body. The data layer adds it to each query, and row-level security catches what we forget."

- **SDE II:** checks for each object whether this user may see it, and not only whether they are logged in.
- **Senior:** adds a second barrier, and thinks of caches, search, exports and background jobs.
- **Staff:** weighs separation against running costs per kind of customer, and proves it with tests that log in as one company and ask for the data of another.`,
    mistakes: `- Taking the company from the request. Whoever changes the number in the address sees other data.
- Testing with a single company. Every missing filter stays invisible.
- Letting the program connect as the owner of the tables. In PostgreSQL, for example, policies do not apply to the owner unless you force them to.`,
  },
];
