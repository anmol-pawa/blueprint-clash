import { printCurve, type SystemLesson } from "@/lib/lessons/system";
import type { AutoscaleSpec } from "@/lib/sim/autoscale";
import { erlangArrivalsResponse, estimateBalancer, powerOfTwoClosedForm, type BalancerAlgorithm, type InstanceSpec } from "@/lib/sim/balancer";
import { simulateBalancer } from "@/lib/sim/balancerSim";
import { detectionTime, equalConnectionShares, requestsToDeadServer, secondsToFalseRemoval, type HealthCheckSpec } from "@/lib/sim/healthCheck";
import { mm1, mmc } from "@/lib/sim/queueing";
import { highestSafeTarget, runScaler } from "@/lib/sim/scaleRun";
import { cutOff, secondsToEven, sessionsPerServer, type StickySpec } from "@/lib/sim/stickyLoad";

/**
 * Load Balancer Junction lessons (CURRICULUM H3). Original wording. Every figure and every number in the text that a model
 * can produce comes from a solver; `tests/balancer-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const rounded = (v: number) => count(Number(v.toPrecision(2)));
const pct = (v: number) => `${Math.round(v * 100)} %`;
const good = (text: string) => ({ ok: true, text }), weak = (text: string) => ({ ok: false, text });

// ---- Which server? -----------------------------------------------------------------------------------------
const NEW = 6, OLD = 4, WORKERS = 8, NEW_MS = 40, OLD_MS = 80, RATE = 1_200;
const pool = (weights: boolean): InstanceSpec[] => [
  ...Array.from({ length: NEW }, () => ({ servers: WORKERS, serviceRate: 1_000 / NEW_MS, weight: weights ? OLD_MS / NEW_MS : 1 })),
  ...Array.from({ length: OLD }, () => ({ servers: WORKERS, serviceRate: 1_000 / OLD_MS, weight: 1 })),
];
const newLimit = (WORKERS * 1_000) / NEW_MS, oldLimit = (WORKERS * 1_000) / OLD_MS, poolLimit = NEW * newLimit + OLD * oldLimit;
const evenShare = estimateBalancer("round-robin", pool(false), RATE);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Utilisation of the new and the old servers: exact shares where the rule is fixed, simulated where it reacts. */
const mixed = (algorithm: BalancerAlgorithm, weights = false): [number, number] => {
  const fixed = algorithm === "round-robin" || algorithm === "weighted-round-robin", servers = pool(weights);
  const rho = fixed ? estimateBalancer(algorithm, servers, RATE).instances.map((i) => i.rho) : simulateBalancer(algorithm, servers, RATE, 60_000, 3).rho;
  return [mean(rho.slice(0, NEW)), mean(rho.slice(NEW))];
};
const loadCell = (rho: number) => (rho >= 1 ? weak(`${pct(rho)}: overloaded`) : good(pct(rho)));
const MIXED: [string, [number, number]][] = [
  ["Round robin", mixed("round-robin")],
  ["Weighted 2 to 1", mixed("weighted-round-robin", true)],
  ["Two random picks", mixed("power-of-two")],
  ["Least connections", mixed("least-connections")],
];

const EQUAL = 20, WORK_MS = 50, MU = 1_000 / WORK_MS;
const LOADS = Array.from({ length: 19 }, (_, i) => 5 + i * 5); // 5 % to 95 %
const line = (label: string, seconds: (lambda: number) => number) => ({ label, points: LOADS.map((p): [number, number] => [p, 1_000 * seconds((p / 100) * MU)]) });
const RESPONSE = [
  line("Random", (l) => mm1(l, MU).meanResponse),
  line("Round robin", (l) => erlangArrivalsResponse(EQUAL, l, MU)),
  line("Better of two", (l) => powerOfTwoClosedForm(l, MU)),
  line("One shared queue", (l) => mmc(EQUAL, l * EQUAL, MU).meanResponse),
];
const responseAt = (series: number, load: number) => RESPONSE[series].points.find((p) => p[0] === load)![1];

// ---- Health checks -----------------------------------------------------------------------------------------
const FLEET = 10, TRAFFIC = 8_000, OK_MS = 50, FAIL_MS = 2, ACCIDENT = 0.001;
const CHECK: HealthCheckSpec = { interval: 10, timeout: 5, failures: 3 };
const found = detectionTime(CHECK), lost = requestsToDeadServer(CHECK, TRAFFIC, FLEET);
const magnet = equalConnectionShares([FAIL_MS, ...new Array<number>(FLEET - 1).fill(OK_MS)])[0];
const CHECKS: HealthCheckSpec[] = [CHECK, { interval: 5, timeout: 2, failures: 2 }, { interval: 2, timeout: 1, failures: 2 }, { interval: 1, timeout: 1, failures: 1 }];
const ago = (s: number) => (s >= 2 * 31_536_000 ? `${count(s / 31_536_000)} years` : s >= 86_400 ? `${(s / 86_400).toFixed(1)} days` : `${count(s)} seconds`);
const accident = (h: HealthCheckSpec) => ago(secondsToFalseRemoval(h, ACCIDENT) / FLEET);

// ---- Sessions that stick -----------------------------------------------------------------------------------
const STICKY: StickySpec = { sessions: 7_200, length: 1_800, before: 8, after: 16 }, FULL = 1_000;
/** The second point is close to the first: requests that are free move at once, which should look like a vertical line. */
const MINUTES = [0, 0.1, ...Array.from({ length: 30 }, (_, i) => (i + 1) * 2)];
const oldLoad = (rule: "round-robin" | "least-connections", minutes: number) => (100 * sessionsPerServer(STICKY, rule, minutes * 60).old) / FULL;
const startLoad = STICKY.sessions / STICKY.before / FULL, evenLoad = STICKY.sessions / STICKY.after / FULL;
const SPREAD = [
  { label: "Sticky, new ones in turn", points: MINUTES.map((m): [number, number] => [m, oldLoad("round-robin", m)]) },
  { label: "Sticky, new ones to the emptiest", points: MINUTES.map((m): [number, number] => [m, oldLoad("least-connections", m)]) },
  { label: "Every request free", points: MINUTES.map((m): [number, number] => [m, m === 0 ? 100 * startLoad : 100 * evenLoad]) },
];
const DRAINS = [0, 30, 300];
const cut = (length: number) => DRAINS.map((d) => {
  const share = cutOff(d, length);
  return share < 0.0005 ? good("none") : share < 0.05 ? good(`${(share * 100).toFixed(1)} %`) : weak(share === 1 ? "all" : pct(share));
});

// ---- Autoscaling -------------------------------------------------------------------------------------------
const PER_SERVER = 100, BASE = 1_000, PEAK = 2_000, CLIMB = 180, BOOT = 120, WARM = 30, QUIET = 120, SPAN = 900;
const demand = (t: number) => (t < QUIET ? BASE : t < QUIET + CLIMB ? BASE + ((PEAK - BASE) * (t - QUIET)) / CLIMB : PEAK);
const serversAt = (target: number) => Math.ceil(BASE / PER_SERVER / target);
const scaler = (target: number): AutoscaleSpec => ({ policy: "tracking", min: 2, max: 100, initial: serversAt(target), target, interval: 15, window: 60, delay: BOOT, warmup: WARM, scaleInWindow: 300 });
const TARGETS = [0.5, 0.6, 0.7, 0.8];
const RUNS = TARGETS.map((target) => ({ target, quiet: serversAt(target), ...runScaler(scaler(target), PER_SERVER, demand, SPAN) }));
const tight = RUNS[3], MOMENTS = Array.from({ length: 61 }, (_, i) => i * 14);
const CLIMBING = [
  { label: "Traffic", points: MOMENTS.map((t): [number, number] => [t / 60, demand(t)]) },
  ...[3, 1, 0].map((i) => ({ label: `Capacity, target ${pct(TARGETS[i])}`, points: MOMENTS.map((t): [number, number] => [t / 60, RUNS[i].capacity[t]]) })),
];
const POOL = 20;

export const BALANCER_JUNCTION_LESSONS: SystemLesson[] = [
  {
    id: "balancer-algorithm",
    level: "H3",
    title: "Whose turn is it? Choosing a server for each request",
    oneLiner: "Equal turns are fair only if servers and requests are equal. I send each request to a server with few open ones.",
    cardTopic: "H3.algo",
    requirement: `A shop has **${NEW + OLD} servers** behind a load balancer. ${NEW} are new and need ${NEW_MS} ms per request. ${OLD} are old and need ${OLD_MS} ms. Each handles ${WORKERS} requests at a time, so a new one manages ${count(newLimit)} per second and an old one ${count(oldLimit)}.

Together that is ${count(poolLimit)} per second. In the evening **${count(RATE)} requests per second** arrive, ${pct(RATE / poolLimit)} of what the servers can do.`,
    predict: {
      question: "The balancer uses round robin: every server gets its turn. How do the servers cope in the evening?",
      options: ["The old ones are overloaded, the new ones have time to spare", `All of them are at about ${pct(RATE / poolLimit)}`, "The new ones are overloaded, since they answer faster", "All of them are overloaded a little"],
      explain: `Each server gets ${count(RATE / (NEW + OLD))} requests per second. An old one manages only ${count(oldLimit)}, so its queue grows until requests time out. The new ones are at ${pct(evenShare.instances[0].rho)}. The average on the dashboard still says ${pct(evenShare.poolRho)}, and ${pct(OLD / (NEW + OLD))} of the customers have trouble.`,
    },
    options: [
      { name: "Round robin", how: "One after the other. With weights, stronger servers get more turns.", gain: "Nothing to measure. Easy to predict and to test.", cost: "Knows nothing about slow servers or expensive requests. Weights are wrong as soon as the hardware changes.", pickWhen: "Equal servers, and requests that all take about the same time." },
      { name: "Least connections", how: "Send the request to the server with the fewest open ones.", gain: "A slow server keeps its requests longer, so it automatically gets fewer.", cost: "Needs a correct count of all open requests. A server that fails quickly looks idle and attracts traffic.", pickWhen: "Requests or servers differ, and one balancer sees all traffic. It fits here." },
      { name: "Better of two random ones", how: "Pick two servers at random, and take the one with fewer open requests.", gain: "Nearly as good, and works when many balancers each see only a part.", cost: "A little less even than looking at all servers.", pickWhen: "Many balancers or many servers, such as clients that balance by themselves." },
      { name: "Hash of a key", how: "The same user or the same key always goes to the same server, by consistent hashing.", gain: "The server can keep things in memory for its keys.", cost: "One popular key fills one server. The load is only as even as the keys are.", pickWhen: "Servers with a local cache that is worth more than even load." },
    ],
    decidingFactor: `**How much do requests and servers differ?** If they are all alike, round robin is fine and the easiest to understand. The more they differ, the more it helps to look at what is **open right now**.

Then ask how many balancers there are. Twenty balancers that all look for "the emptiest server" with old numbers find the same one, and fill it together. Two random picks avoid that, because each looks at another pair.`,
    figures: [
      {
        kind: "matrix",
        title: `How busy are the servers at ${count(RATE)} requests per second?`,
        rowHeader: "Rule",
        columns: [`${NEW} new servers`, `${OLD} old servers`],
        rows: MIXED.map(([label, [fresh, old]]) => ({ label, cells: [loadCell(fresh), loadCell(old)] })),
        caption: "The first two rows are calculated, the last two simulated. The weights say that a new server is twice as strong. The last two rules need no such number.",
      },
      {
        kind: "curve",
        title: "Average response time with equal servers",
        xLabel: "load, in % of the capacity",
        yLabel: "ms",
        xLog: false,
        yLog: true,
        xTicks: [0, 20, 40, 60, 80, 100].map((at) => ({ at, label: `${at} %` })),
        yTicks: [20, 50, 100, 200, 500, 1_000].map((at) => ({ at, label: count(at) })),
        series: RESPONSE,
        ...printCurve(RESPONSE, [50, 70, 80, 90, 95], (v) => `${v} %`, rounded),
        caption: `${EQUAL} servers that each handle one request at a time, ${WORK_MS} ms on average with large differences. "Better of two" is the formula for very many servers. One shared queue is the best that any rule can reach; least connections comes close. Servers that handle many requests at a time differ less.`,
      },
    ],
    atTenX: `At ${count(10 * RATE)} requests per second one balancer may still be enough for the traffic, but not for safety: when it fails, everything is gone. So there are several, behind one address or several entries in DNS, and each knows only **its own** open requests. The better of two still works well then.

The load also decides how much the rule matters. In the second figure at 50 % the rules lie between ${rounded(responseAt(3, 50))} and ${rounded(responseAt(0, 50))} ms, and at 95 % between ${rounded(responseAt(3, 95))} and ${rounded(responseAt(0, 95))} ms.`,
    interviewSignal: `Give the reason with the name: "Our requests take between 5 ms and 2 s, so I use least connections. With round robin, one server could get three slow ones in a row."

- **SDE II:** draws a balancer, and knows round robin and least connections.
- **Senior:** picks by how requests differ, and looks at the load of single servers and not only at the average.
- **Staff:** thinks of several balancers with old numbers, new servers with cold caches, and one server that fails faster than the others work.`,
    mistakes: `- Watching only the average load. ${pct(evenShare.poolRho)} on average can hide servers at ${pct(evenShare.instances[NEW].rho)}.
- Sending a new server its full share at once. Its cache is empty and its code is not warm. Let its share grow over a minute ("slow start").
- Saying only "I add a load balancer". Say how it chooses, how it notices a dead server, and what happens when it fails itself.`,
  },
  {
    id: "balancer-health",
    level: "H3",
    title: "Is this server alive? Health checks that help",
    oneLiner: "I state how long a dead server keeps getting traffic. And the check must never take out all servers at once.",
    cardTopic: "H3.health",
    requirement: `**${FLEET} servers** share **${count(TRAFFIC)} requests per second**. The balancer asks each server for \`/health\` every ${CHECK.interval} seconds, waits up to ${CHECK.timeout} seconds, and takes a server out after ${CHECK.failures} failures in a row.

One server loses its power at a random moment. All servers also need the same database.`,
    predict: {
      question: "About how many requests are still sent to the dead server before it is taken out?",
      options: [`About ${rounded(lost)}`, `About ${rounded((TRAFFIC / FLEET) * CHECK.timeout)}`, `About ${rounded(TRAFFIC * found.mean)}`, "None: the balancer notices at once"],
      explain: `The first check after the crash comes ${CHECK.interval / 2} seconds later on average. Two more follow, ${CHECK.interval} seconds apart, and the last one must run into its ${CHECK.timeout} second limit: ${found.mean} seconds together. In that time the server gets a tenth of the traffic, ${count(TRAFFIC / FLEET)} per second.`,
    },
    options: [
      { name: "Is the port open?", how: "The balancer only opens a connection.", gain: "Costs nothing, and works for every protocol.", cost: "A program that hangs often still has an open port.", pickWhen: "Services that do not speak HTTP, or as a first step." },
      { name: "Shallow check", how: "/health answers OK if this process can work, without asking others.", gain: "Says something about this server only. No chain reaction.", cost: "Does not see that this one server cannot reach the database.", pickWhen: "The usual choice for taking servers out. It fits here." },
      { name: "Deep check", how: "/health also tries the database and other services.", gain: "Finds a server with a wrong password or a broken route.", cost: "If the database is slow, all servers fail the check together, and nobody is left to serve anything.", pickWhen: "For alarms and before a new server joins. For taking servers out only with a limit on how many." },
      { name: "Watch the real traffic", how: "Count errors and timeouts of real requests per server, and pause a server that has far more than the others.", gain: "Reacts within seconds, and sees faults that /health does not.", cost: "Needs enough traffic, and a limit on how many may be paused.", pickWhen: "Much traffic, together with a shallow check." },
    ],
    decidingFactor: `**Would another server do better?** Taking a server out only helps if the fault is its own. If the database is down, all servers have the same fault, and removing them makes a small problem a total one: pages from the cache would still have worked.

So keep the check about the server itself, and add a floor: if more than, say, half of the servers fail, the balancer should ignore the checks and use all of them.

For the time until then, let the balancer **try once more on another server**, if the request is safe to repeat. Then most of the ${rounded(lost)} requests are slow or unnoticed, and not lost.`,
    figures: [
      {
        kind: "bars",
        title: "Requests sent to a dead server",
        unit: "requests, on average",
        parts: ["Requests"],
        rows: CHECKS.map((h) => ({
          label: `Every ${h.interval} s, ${h.failures} ${h.failures === 1 ? "failure" : "failures"}`,
          values: [requestsToDeadServer(h, TRAFFIC, FLEET)],
          text: count(requestsToDeadServer(h, TRAFFIC, FLEET)),
          note: `a healthy server is taken out by accident about every ${accident(h)}`,
        })),
        caption: `The limit for an answer is ${CHECKS.map((h) => h.timeout).join(", ").replace(/, (\d+)$/, " and $1")} s. For the accidents, 1 check in ${count(1 / ACCIDENT)} fails without a reason, each on its own. Real hiccups come in groups, so accidents are more frequent than this.`,
      },
      {
        kind: "bars",
        title: "One of ten servers answers every request with an error, at once",
        unit: "% of all requests that fail",
        parts: ["Failed"],
        rows: [
          { label: "Round robin", values: [100 / FLEET], text: pct(1 / FLEET), note: "its normal share" },
          { label: "Least connections", values: [100 * magnet], text: pct(magnet), note: "it is always free, so it gets most of the traffic" },
        ],
        caption: `Errors take ${FAIL_MS} ms, good answers ${OK_MS} ms. Least connections keeps the number of open requests equal, and the server that fails is done ${OK_MS / FAIL_MS} times as fast. The formula is for many open requests; a simulation of this fleet gives some points less.`,
      },
      {
        kind: "matrix",
        title: "What does each check notice?",
        rowHeader: "Check",
        columns: ["Program hangs", "Only this server cannot reach the database", "Database down for all"],
        rows: [
          { label: "Port open", cells: [weak("often missed"), weak("missed"), good("all stay")] },
          { label: "Shallow", cells: [good("taken out"), weak("missed"), good("all stay")] },
          { label: "Deep", cells: [good("taken out"), good("taken out"), weak("all taken out")] },
          { label: "Shallow, and real traffic with a limit", cells: [good("taken out"), good("taken out"), good("most stay")] },
        ],
        caption: "This is the usual behaviour and not calculated. It depends on how the check is written: a hanging program is only noticed if /health needs the part that hangs.",
      },
    ],
    atTenX: `With ${count(10 * FLEET)} servers one dead server is only 1 % of the traffic, but some server is broken nearly every day. Nobody should get up for that: take it out, replace it, and write it down.

The checks themselves grow as well. ${count(10 * FLEET)} servers that are each asked by 50 balancers every ${CHECK.interval} seconds answer ${count((50 * 10 * FLEET) / CHECK.interval)} checks per second in total, 5 per server. That is fine for a shallow check. A deep one would ask the database ${count((50 * 10 * FLEET) / CHECK.interval)} times per second, for nothing.`,
    interviewSignal: `Calculate the gap: "A check every ${CHECK.interval} seconds and ${CHECK.failures} failures means about ${found.mean} seconds. Until then a tenth of the requests fail, so the balancer repeats reads on another server."

- **SDE II:** adds health checks, and knows that a dead server is not noticed at once.
- **Senior:** separates "restart me" from "send me no traffic", keeps the check shallow, and names the time until removal.
- **Staff:** plans for faults that all servers share, sets a floor for how many may be out, and knows that fast errors attract traffic.`,
    mistakes: `- One check for two questions. "Is the process stuck?" leads to a restart, "is it ready?" only to less traffic. A server that is still loading needs time, and no restart.
- Restarting servers because the database is slow. They all come back with empty caches and open new connections, which makes it worse.
- Answering \`/health\` from a thread of its own, while all threads that do the work are stuck.`,
  },
  {
    id: "balancer-sticky",
    level: "H3",
    title: "New servers, and the old ones stay full",
    oneLiner: "What sticks to a server cannot be balanced. I keep servers free of state, so that any of them can take the next request.",
    cardTopic: "H3.sticky",
    requirement: `A shop keeps the **shopping cart in the memory** of the server. A cookie makes sure that each visitor always gets the same one ("sticky session"). A visit lasts **${STICKY.length / 60} minutes** on average.

A sale begins. ${STICKY.before} servers hold ${count(STICKY.sessions)} visits, and one server can carry ${count(FULL)}, so they are at ${pct(startLoad)}. You add **${STICKY.after - STICKY.before} more servers**.`,
    predict: {
      question: "Visitors keep coming and going at the same rate, and new ones are spread in turn over all servers. How busy are the old servers 10 minutes later?",
      options: [`About ${Math.round(oldLoad("round-robin", 10))} %`, `About ${pct(evenLoad)}`, `About ${pct(startLoad)}`, "About 60 %"],
      explain: `Visits that are open stay where they are. After 10 of ${STICKY.length / 60} minutes about ${pct(Math.exp(-600 / STICKY.length))} of them are still going on. The rest has been replaced by new visits, and half of those also went to the old servers. You pay for twice as many servers, and the full ones hardly notice.`,
    },
    options: [
      { name: "Sticky sessions", how: "A cookie, or a hash of the address, leads to the same server each time.", gain: "No change to the program. Whatever is in memory is there.", cost: "New servers help late, a crash loses every cart on that server, and each release does the same.", pickWhen: "An old program that you cannot change yet, or a cache that may be lost." },
      { name: "State in a shared store", how: "The cart is in a database or a shared cache. Servers keep nothing between two requests.", gain: "Any server can take any request. Adding, removing and crashing are harmless.", cost: "One more call per request, and a store that has to be available.", pickWhen: "The normal design for web servers. It fits here." },
      { name: "State with the client", how: "A signed cookie holds the little that is needed.", gain: "No store at all.", cost: "Sent with each request, a few KB at most, and old copies can come back.", pickWhen: "Small things that are not secret, such as the language." },
      { name: "Limit the age of connections", how: "For WebSockets and long HTTP/2 connections: close each one politely after some minutes. The client connects again.", gain: "Load moves to new servers, without a change to the protocol.", cost: "Many new connections. Clients must add a random delay, or all come back together.", pickWhen: "The connection has to be long. Then this is the only thing that moves load." },
    ],
    decidingFactor: `**What is lost if the next request goes to another server?** If the answer is "nothing", every request can go to the emptiest server, and most problems of this lesson disappear. If it is "the cart", move the cart. If it is "a warm cache", sticking is an optimisation, and losing it may only cost time.

The same trap exists without cookies. A **layer 4** balancer chooses a server once per **connection**. HTTP/2 and gRPC send thousands of requests over one connection, so all of them go to one server. A **layer 7** balancer reads the requests and chooses for each one.`,
    figures: [
      {
        kind: "curve",
        title: `How busy are the ${STICKY.before} old servers?`,
        xLabel: "minutes since the new servers joined",
        yLabel: "% busy",
        xLog: false,
        yLog: false,
        xTicks: [0, 15, 30, 45, 60].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 20, 40, 60, 80, 100].map((at) => ({ at, label: `${at} %` })),
        series: SPREAD,
        ...printCurve(SPREAD, [0, 10, 20, 30, 60], (v) => `${v} min`, (v) => `${Math.round(v)} %`),
        caption: `Averages, with visits of very different lengths. If the emptiest server gets the new visits, all are even after ${Math.round(secondsToEven(STICKY) / 60)} minutes. In that time the new servers get every new visitor, with cold caches.`,
      },
      {
        kind: "matrix",
        title: "A server stops for a release: how much is cut off?",
        rowHeader: "Lasts on average",
        columns: ["Stops at once", "Waits 30 s", "Waits 5 min"],
        rows: [
          { label: "Request, 50 ms", cells: cut(0.05) },
          { label: "Upload, 1 min", cells: cut(60) },
          { label: "WebSocket, 30 min", cells: cut(1_800) },
        ],
        caption: "Of what is open when the server gets its last new request (\"draining\"). For short requests 30 seconds are plenty. For long connections no waiting time is enough: the client must be able to connect again and continue.",
      },
    ],
    atTenX: `With ${count(10 * STICKY.before)} servers, some server is being replaced nearly all the time: releases, crashes, scaling. With sticky carts, every release throws all carts away, one server after the other. So teams release at night, and rarely. That is the real price, and it grows with the number of releases.

A shared store moves the question: ${count(10 * STICKY.sessions)} visits with 10 KB each are only ${count((10 * STICKY.sessions * 10_000) / 1e6)} MB, which fits into the memory of one machine. The store needs a copy for the case that this machine fails.`,
    interviewSignal: `Say it before you are asked: "The servers keep no state, the cart is in Redis. So I can add and remove servers at any time."

- **SDE II:** keeps web servers free of state, and knows what a sticky session is.
- **Senior:** explains layer 4 and layer 7 with an example, and lets servers finish their requests before they stop.
- **Staff:** finds hidden stickiness, such as gRPC connections, local caches and uploads in parts, and plans how long connections move.`,
    mistakes: `- Scaling out, seeing no effect, and scaling out again. First look at the load **per server**.
- Sticking by IP address. A whole company can come from one address, and a phone changes its address on the way home.
- Stopping the process as soon as the platform asks. First become "not ready", wait until the balancers know it, finish what is open, and then stop.`,
  },
  {
    id: "balancer-autoscale",
    level: "H3",
    title: "Autoscaling is late. How much room do you need?",
    oneLiner: "New servers take minutes. Until then the running ones must carry the growth, and that decides the target load.",
    cardTopic: "H3.scale",
    requirement: `A ticket shop gets **${count(BASE)} requests per second**. When a concert is announced, that grows to **${count(PEAK)} within ${CLIMB / 60} minutes**. One server handles ${PER_SERVER} per second.

A new server needs **${BOOT / 60} minutes** to start, and another ${WARM} seconds to get up to speed. The autoscaler looks every 15 seconds at the average load of the last minute, and orders as many servers as it takes to be at the **target load** again.`,
    predict: {
      question: `To save money, the target is ${pct(tight.target)}. For about how long are requests refused?`,
      options: [`About ${(tight.secondsShort / 60).toFixed(1)} minutes`, "Not at all", `About ${WARM} seconds`, `About ${BOOT / 60} minutes`],
      explain: `Longer than one server takes to start. A server cannot be more than 100 % busy, so the scaler never sees how large the demand is. With a target of ${pct(tight.target)} it orders at most a quarter more each time (100 / 80 = 1.25), and has to wait for those before it can see that they are not enough.`,
    },
    options: [
      { name: "More room", how: "Set the target lower, so that running servers can carry the growth until help arrives.", gain: "Works for growth that nobody has announced.", cost: `Paid for all day: ${RUNS[0].quiet} servers at a target of ${pct(RUNS[0].target)}, and ${tight.quiet} at ${pct(tight.target)}.`, pickWhen: "Traffic jumps without warning. The basis of every design." },
      { name: "Scale by the calendar", how: "Start the servers before the event, by a plan or a forecast from last week.", gain: "The servers are there when they are needed, and only then.", cost: "Somebody has to know about the event, and surprises stay surprises.", pickWhen: "Known peaks: a concert, a sale, every morning at 9. It fits here, together with some room." },
      { name: "Faster servers", how: "Ready-made images, less work at the start, and stopped machines in reserve.", gain: "Shortens the time in which room is needed. Helps against every surprise.", cost: "Work on the program, and a small price for the reserve.", pickWhen: "Starting takes minutes and most of that is avoidable. Often the best first step." },
      { name: "Wait or refuse", how: "Put work into a queue, or refuse the least important requests early.", gain: "The service survives any peak, also one above the largest fleet.", cost: "Some customers wait or get an error.", pickWhen: "Always, as the last line of defence. A waiting room is usual for ticket sales." },
    ],
    decidingFactor: `**How much does the traffic grow in the time that a new server needs?** If it can double in that time, the running servers must be at most ${pct(highestSafeTarget(2))} busy: 1 divided by the growth. If it grows by a quarter, ${pct(highestSafeTarget(1.25))} is enough.

So there are two ways to a cheaper fleet: start faster, or know earlier. A higher target without one of these saves money until the day of the concert.`,
    figures: [
      {
        kind: "curve",
        title: "Traffic, and what the servers can do",
        xLabel: "minutes",
        yLabel: "requests per second",
        xLog: false,
        yLog: false,
        xTicks: [0, 2, 4, 6, 8, 10, 12, 14].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 1_000, 2_000, 3_000, 4_000].map((at) => ({ at, label: count(at) })),
        series: CLIMBING,
        ...printCurve(CLIMBING, [0, 3, 5, 7, 9, 12], (v) => `${v.toFixed(1)} min`, count),
        caption: `The growth begins at minute ${QUIET / 60}. Where a capacity line is below the traffic, requests are refused. At first all lines stay flat: servers have been ordered, but are not ready.`,
      },
      {
        kind: "bars",
        title: "What a higher target costs",
        unit: `requests refused in ${SPAN / 60} minutes`,
        parts: ["Refused"],
        rows: RUNS.map((r) => ({ label: `Target ${pct(r.target)}`, values: [r.refused], text: count(r.refused), note: `${r.quiet} servers on a quiet day` })),
        caption: "Refused requests are not sent again here. In reality people reload, which makes it worse. The slope of the traffic is an assumption: put in your own.",
      },
    ],
    atTenX: `At ${count(10 * PEAK)} requests per second the web servers are no longer the problem. Each opens a pool of ${POOL} connections to the database, so ${count((10 * PEAK) / PER_SERVER / 0.5)} servers want ${count(((10 * PEAK) / PER_SERVER / 0.5) * POOL)} connections. A database that is happy with a few hundred falls over, and **autoscaling has caused it**.

So set a largest number of servers that the parts behind them can bear, put a connection pooler in between, and test the peak beforehand. The cloud also has limits: ask for the quota before the concert.`,
    interviewSignal: `Name the delay: "A new server takes ${BOOT / 60} minutes. Traffic can double in that time, so I run at ${pct(highestSafeTarget(2))}, and for announced events I scale up beforehand."

- **SDE II:** adds autoscaling with a metric, a smallest and a largest number.
- **Senior:** calculates the room from the starting time, and scales down slowly so that the fleet does not swing.
- **Staff:** follows the peak to the database and to other limits, and compares the price of the room with the price of refused customers.`,
    mistakes: `- Scaling by CPU when the servers wait for something else. If all threads wait for a slow database, the CPU is idle. Use open requests per server, or the age of the oldest job in the queue.
- Removing servers as quickly as adding them. A short dip in the traffic, and you are short again. Out fast, in slowly.
- A smallest number of 1: when it fails, everything is gone. With 2, each must be able to carry everything alone.`,
  },
];
