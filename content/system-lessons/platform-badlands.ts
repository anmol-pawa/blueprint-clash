import { bloomFalsePositiveRate, hllStdError } from "@/lib/estimation";
import { printCurve, type MatrixFigure, type SystemLesson } from "@/lib/lessons/system";
import { formatLatency } from "@/lib/estimation/latency";
import { batchScan, missingShare, waitFor, type DelayMix } from "@/lib/sim/eventTime";
import { cellChanges, cellsTouched, cityPoints, geohash, Grid, QuadTree, scanAll, sharedPrefix, shareInOwnCell, strip, type Point } from "@/lib/sim/geo";
import { anyOf, goodChangesHeldUp, pageTime, releaseTakenBack } from "@/lib/sim/serviceSplit";
import { countMinBound, differentUsers, hllBytes } from "@/lib/sim/sketches";
import { pct, size } from "../forge/shared";

/**
 * Platform Port and Big Data Badlands lessons (CURRICULUM H13). Original wording. Every figure and every number in the text
 * that a model can produce comes from a solver; `tests/badlands-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const two = (v: number) => Number(v.toPrecision(2));
const share = (v: number) => (v > 0 && two(v) < 0.0001 ? "under 0.01 %" : pct(two(v)));
const bytes = (v: number) => size(two(v)).replace(/(\.\d)0 /, "$1 ");
const MINUTE = 60, HOUR = 3_600, DAY = 86_400;
/** "52 s", "43 min", "2.4 h". */
const span = (s: number) => {
  const [unit, name] = s < 100 ? [1, "s"] : s < 100 * MINUTE ? [MINUTE, "min"] : s < 48 * HOUR ? [HOUR, "h"] : [DAY, "days"];
  return `${two(s / (unit as number))} ${name}`;
};
const good = (text: string) => ({ ok: true, text });
const weak = (text: string) => ({ ok: false, text });

// ---- One program or many -----------------------------------------------------------------------------------
const TEAMS = 4, CHANGES = 3, BAD = 0.02, CALLS = 6, SLOW = 0.01, UP = 0.999;
const PAGE = { work: 0.06, hop: 0.002, calls: CALLS };
const perDay = TEAMS * CHANGES;
const TEAM_COUNTS = Array.from({ length: 50 }, (_, i) => i + 1);
const TRAINS = ([["5 % of changes are bad", 0.05], ["2 %", 0.02], ["0.5 %", 0.005]] as const)
  .map(([label, bad]) => ({ label, points: TEAM_COUNTS.map((t): [number, number] => [t, 100 * releaseTakenBack(t * CHANGES, bad)]) }));
const CALL_COUNTS = Array.from({ length: 100 }, (_, i) => i + 1);
const FANOUT = ([["At least one call is slow", SLOW], ["At least one call fails", 1 - UP]] as const)
  .map(([label, p]) => ({ label, points: CALL_COUNTS.map((n): [number, number] => [n, 100 * anyOf(n, p)]) }));

// ---- Near --------------------------------------------------------------------------------------------------
const SIDE = 50, DRIVERS = 50_000, RADIUS = 2, EVERY = 4, SPEED = 30, CELL = 1, LEAF = 100;
const DENSITY = DRIVERS / (SIDE * SIDE);
const city = cityPoints(42, DRIVERS, SIDE, 0.6, 5);
const MIDDLE: Point = { x: 25.3, y: 24.6 }, EDGE: Point = { x: 6.4, y: 8.7 };
const grid = new Grid(city, CELL), tree = QuadTree.over(city, SIDE, LEAF);
const WAYS = ([
  ["Read all drivers", (q: Point) => scanAll(city, q, RADIUS)],
  ["Index on one coordinate", (q: Point) => strip(city, q, RADIUS)],
  [`Cells of ${CELL} km`, (q: Point) => grid.search(q, RADIUS)],
  ["Quadtree", (q: Point) => tree.search(q, RADIUS)],
] as const).map(([label, find]) => ({ label, middle: find(MIDDLE), edge: find(EDGE) }));
const CELL_SIZES = Array.from({ length: 61 }, (_, i) => 10 ** (i / 30 - 1)); // 0.1 to 10 km
const CELL_CURVE = ([
  ["Cells to look up", (s: number) => cellsTouched(RADIUS, s)],
  ["Drivers to read", (s: number) => cellsTouched(RADIUS, s) * s * s * DENSITY],
] as const).map(([label, f]) => ({ label, points: CELL_SIZES.map((s): [number, number] => [s, f(s)]) }));
const moved = (cellChanges(SPEED, CELL) * EVERY) / HOUR;
const WEST = geohash(51.48, -0.0001, 6), EAST = geohash(51.48, 0.0001, 6);

// ---- Sketches ----------------------------------------------------------------------------------------------
const USERS = 100e6, DAILY = 0.4, VIEWS = 500e6, VIDEOS = 2e6, ID_BYTES = 8, PRECISION = 14;
const REGISTERS = 2 ** PRECISION, sketch = hllBytes(REGISTERS), sketchError = hllStdError(PRECISION);
const week = differentUsers(USERS, DAILY, 7), daily = USERS * DAILY;
const evenPoint = sketch / ID_BYTES;
const VIEWERS = Array.from({ length: 65 }, (_, i) => Math.round(10 ** (i / 8))); // 1 to 100 million
const MEMORY = ([
  ["List of ids", (n: number) => n * ID_BYTES],
  ["One bit per known user", () => USERS / 8],
  ["HyperLogLog", () => sketch],
] as const).map(([label, f]) => ({ label, points: [...new Set(VIEWERS)].map((n): [number, number] => [n, f(n)]) }));
const CM = { width: 27_183, depth: 5, cellBytes: 4 };
const cmBound = countMinBound(CM.width, CM.depth, VIEWS);

// ---- Windows -----------------------------------------------------------------------------------------------
const CLICKS = 20_000, OFFLINE = 0.03, CLICK_BYTES = 200, READ = 100e6;
const DELAYS: DelayMix = [{ share: 1 - OFFLINE, mean: 2 }, { share: OFFLINE, mean: 30 * MINUTE }];
const ALLOWED = 0.0001, missing = (wait: number) => missingShare(DELAYS, HOUR, wait), longWait = waitFor(DELAYS, HOUR, ALLOWED);
const NIGHT = 3 * HOUR;
const invoice = (wait: number) => ({ ok: missing(wait) <= ALLOWED * 1.0001, text: `${share(missing(wait))} missing` });
const WINDOW_ROWS: MatrixFigure["rows"] = [
  { label: "Count by arrival time", cells: [good("at once"), weak(`${share(missing(0))} in a later hour`), weak("no, the result depends on the day")] },
  { label: "Close each hour at its end", cells: [good("at once"), invoice(0), good("yes, if the events are kept")] },
  { label: `Wait ${span(longWait)}, then close`, cells: [weak(`after ${span(longWait)}`), invoice(longWait), good("yes, if the events are kept")] },
  { label: "Early number, corrected for a day", cells: [good("at once, then better"), invoice(DAY), good("yes, if the events are kept")] },
  { label: "Batch at 03:00", cells: [weak(`after ${span(NIGHT)} to 26 h`), invoice(NIGHT), good("yes, run it again")] },
];
const WAITS = [...Array.from({ length: 81 }, (_, i) => 10 ** ((i * Math.log10(3 * HOUR)) / 81)), MINUTE, 10 * MINUTE, HOUR, 3 * HOUR].sort((a, b) => a - b); // 1 s to 3 h
const LATE = ([["Windows of 1 minute", MINUTE], ["1 hour", HOUR], ["1 day", DAY]] as const)
  .map(([label, w]) => ({ label, points: WAITS.map((t): [number, number] => [t, 100 * missingShare(DELAYS, w, t)]) }));
const dayBytes = CLICKS * DAY * CLICK_BYTES, WORKERS = 50;

export const PLATFORM_BADLANDS_LESSONS: SystemLesson[] = [
  {
    id: "platform-split",
    level: "H13",
    title: "One program or many services?",
    oneLiner: "I start with one program with clear modules, and split off a service when a team or a load needs to go its own way.",
    cardTopic: "H13.services",
    requirement: `A shop runs as one program with one database. **${TEAMS} teams** work on it, and each finishes about ${CHANGES} changes per day. All changes go live together, once a day. About **${pct(BAD)}** of the changes turn out to be bad, and then the whole release is taken back.

The traffic is no problem: 300 requests per second. A new colleague says: "We need microservices, or we will never scale."`,
    predict: {
      question: `${perDay} changes go live together each day, and ${pct(BAD)} of all changes are bad. On how many days is the release taken back?`,
      options: [`On about ${share(releaseTakenBack(perDay, BAD))} of the days`, "On about 2 % of the days", "On about half of the days", "On nearly all days"],
      explain: `A release is good only if all ${perDay} changes are. So one release in five is taken back, and the good changes of the other teams go back with it. This cost grows with the number of teams, and not with the traffic.`,
    },
    options: [
      { name: "One program", how: "One code base, one release, one database.", gain: "Calls are fast and cannot get lost. One transaction can cover everything.", cost: "All release together. After some years, everything may depend on everything.", pickWhen: "A new product, and up to a few teams." },
      { name: "One program with modules", how: "Each module owns its tables and offers an interface. A check in the build forbids going around it.", gain: "Clear borders without a network between them. A module can become a service later.", cost: "Still one release and one process. A memory leak in one module takes all down.", pickWhen: "Several teams, and no part needs special treatment. It fits here." },
      { name: "Split off one service", how: "The part that hurts moves out, with its own data. The rest stays as it is.", gain: "You solve the problem you have, and learn to run a second service.", cost: "Each call to it can now be slow or fail, and a transaction across the border is gone.", pickWhen: "One part needs other machines, other rules or a much faster rhythm." },
      { name: "Many services", how: "Each team runs its own services, with their own data and releases.", gain: "Teams release when they like. Each service scales and fails alone, if it is built well.", cost: "Needs automatic releases, traces, timeouts, and people on call for each service.", pickWhen: "Many teams that wait for each other, and a platform that carries the basics." },
    ],
    decidingFactor: `**Who waits for whom?** With ${TEAMS} teams, a joint release holds up ${two(goodChangesHeldUp(perDay, BAD))} good changes per day on average. With 40 teams, it is taken back on ${share(releaseTakenBack(40 * CHANGES, BAD))} of the days, and nobody gets anything out. That is the best reason to split.

Smaller steps come first: release several times a day, and hide unfinished work behind flags. With each change released alone, a bad one takes back only itself, and that works with one program too.

Traffic alone is a weak reason. One program also runs on twenty machines.`,
    figures: [
      {
        kind: "curve",
        title: "One joint release per day: how often is it taken back?",
        xLabel: "teams",
        yLabel: "share of days",
        xLog: false,
        yLog: false,
        xTicks: [1, 10, 20, 30, 40, 50].map((v) => ({ at: v, label: String(v) })),
        yTicks: [0, 25, 50, 75, 100].map((v) => ({ at: v, label: `${v} %` })),
        series: TRAINS,
        ...printCurve(TRAINS, [1, TEAMS, 10, 40], String, (v) => share(v / 100)),
        caption: `${CHANGES} changes per team and day. Changes are bad independently of each other. Better tests move you to a lower line, smaller releases move you to the left.`,
      },
      {
        kind: "curve",
        title: "What a page pays for each further call",
        xLabel: "calls for one page",
        yLabel: "share of pages",
        xLog: false,
        yLog: false,
        xTicks: [1, 25, 50, 75, 100].map((v) => ({ at: v, label: String(v) })),
        yTicks: [0, 25, 50, 75].map((v) => ({ at: v, label: `${v} %` })),
        series: FANOUT,
        ...printCurve(FANOUT, [1, CALLS, 25, 100], String, (v) => share(v / 100)),
        caption: `${pct(SLOW)} of the calls to each service are slow, and ${pct(two(1 - UP))} fail. Calls are independent and nothing is tried again. Inside one program, these calls would be function calls.`,
      },
      {
        kind: "matrix",
        title: "What does each design give you?",
        rowHeader: "You want to",
        columns: ["One program", "With modules", "Many services"],
        rows: [
          { label: "release one part alone", cells: [weak("no"), weak("no"), good("yes, if interfaces stay stable")] },
          { label: "scale one part alone", cells: [weak("only all of it"), weak("only all of it"), good("yes")] },
          { label: "change two parts in one transaction", cells: [good("yes"), good("yes, in one database"), weak("no, needs a saga")] },
          { label: "move a border between parts", cells: [good("yes, if the code is clear"), good("yes, one change"), weak("slow, in several steps")] },
          { label: "keep a crash in one part", cells: [weak("no"), weak("no"), good("yes, with timeouts and fallbacks")] },
          { label: "find a fault quickly", cells: [good("one log, one debugger"), good("one log, one debugger"), weak("needs traces")] },
        ],
        caption: "This table is a judgement and not computed. The worst mix is many services with one shared database: the costs of both, and no separate releases.",
      },
    ],
    atTenX: `With ten times the **traffic**, add servers and care for the database first. The split changes little: in the program, the page takes ${formatLatency(pageTime(PAGE, "inside"))}. With ${CALLS} calls one after another, it takes ${formatLatency(pageTime(PAGE, "in turn"))}, at an assumed ${formatLatency(PAGE.hop)} per call. Only calls made at the same time can make it faster.

With ten times the **teams**, split along the business: catalogue, orders, payments. A border is good if most changes stay on one side of it. Then somebody has to build the common ground: a way to release, to find services, to see traces and to pass on secrets.`,
    interviewSignal: `Give a reason before you draw ten boxes: "I start with one program and clear modules. I would split off image processing first, since it needs other machines. I split the rest when teams wait for each other."

- **SDE II:** names gains and costs of both, and keeps each service's data behind its interface.
- **Senior:** counts what a call costs in time and in failures, and says what replaces the lost transaction.
- **Staff:** links the split to teams and to the order of the steps, and can also argue for joining services again.`,
    mistakes: `- Services that share tables. Nobody can change a column alone any more.
- Services cut by layer, such as one for the database and one for the rules. Each new feature then touches all of them.
- To rewrite everything at once. Move one part, send its traffic over step by step, then take the next.`,
  },
  {
    id: "data-nearby",
    level: "H13",
    title: "How do I find what is near?",
    oneLiner: "I cut the map into cells, look up the cell and its neighbours, and then check the real distance.",
    cardTopic: "H13.geo",
    requirement: `A ride service has **${count(DRIVERS)} drivers** on the road in a city of ${SIDE} by ${SIDE} km. Most of them are in the centre. Each phone sends its position every **${EVERY} seconds**, which makes ${count(DRIVERS / EVERY)} updates per second.

A customer wants a car. The service looks for drivers within **${RADIUS} km**.`,
    predict: {
      question: `You cut the map into squares of ${RADIUS} km. You look for drivers within ${RADIUS} km, but only in the square in which the customer stands. How many of them do you miss on average?`,
      options: [`About ${share(1 - shareInOwnCell(RADIUS, RADIUS))}`, "About 5 %", "About 30 %", "None, the square is as wide as the radius"],
      explain: "A customer rarely stands in the middle of a square. Near a border, half of the circle lies next door, and in a corner three quarters. So always look at the neighbours too. It is the most common mistake with cells.",
    },
    options: [
      { name: "Index on latitude and longitude", how: "An ordinary database index on two columns.", gain: "Nothing new to run.", cost: "Only the first column narrows the search. It reads a strip across the whole city.", pickWhen: "A few thousand places, such as the branches of a shop." },
      { name: "Cells of a fixed size", how: "Each position gets the name of its cell. Look up all cells that touch the circle, then check the distance.", gain: "An update is a change in a hash table, and mostly not even that.", cost: "One size for all: cells in the centre are full, and those outside are empty.", pickWhen: "Things move all the time, and you search with similar distances. It fits here." },
      { name: "Quadtree", how: "A square splits into four once it holds too many. Dense areas get small cells.", gain: "Each cell holds a similar number, in the city as in the desert.", cost: "More complex, and it has to split and join while positions change. Usually kept in memory.", pickWhen: "The density differs a lot, and things rarely move, such as restaurants." },
      { name: "Spatial index of the database", how: "For example an R-tree in PostGIS. You ask for a distance, and it does the rest.", gain: "Exact distances, areas of any shape, and filters in the same query.", cost: "Each update changes the index on disk. Many moving things are hard work for it.", pickWhen: "Places that stay, with up to millions of rows. Often the right first answer." },
    ],
    decidingFactor: `**How often do things move, and how unevenly are they spread?** For shops and restaurants, take the spatial index that your database has. For drivers, the updates decide.

At ${SPEED} km/h, a driver enters a new cell of ${CELL} km about every ${span(HOUR / cellChanges(SPEED, CELL))}. So only ${share(moved)} of the updates change a cell's list. The others replace a position in memory. The list may be lost in a crash: after ${EVERY} seconds, every phone has sent its position again.`,
    figures: [
      {
        kind: "bars",
        title: `One search within ${RADIUS} km of the centre: drivers read`,
        unit: "drivers",
        parts: ["Within reach", "Read for nothing"],
        rows: WAYS.map(({ label, middle, edge }) => ({
          label,
          values: [middle.found.length, middle.read - middle.found.length],
          text: count(middle.read),
          note: `At the edge of the city: ${count(edge.read)} read, ${count(edge.found.length)} within reach`,
        })),
        caption: `Counted by running each search on a made-up city of ${count(DRIVERS)} drivers. The quadtree splits squares with more than ${LEAF}. It looked up ${WAYS[3].middle.lookups} nodes in the centre and ${WAYS[3].edge.lookups} at the edge. The cells took ${WAYS[2].middle.lookups} and ${WAYS[2].edge.lookups} lookups.`,
      },
      {
        kind: "curve",
        title: "How large should a cell be?",
        xLabel: "side of a cell",
        yLabel: "per search",
        xLog: true,
        yLog: true,
        xTicks: [[0.1, "100 m"], [1, "1 km"], [10, "10 km"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        yTicks: [1, 10, 100, 1000, 10_000].map((v) => ({ at: v, label: count(v) })),
        series: CELL_CURVE,
        ...printCurve(CELL_CURVE, [0.1, 0.5, 1, 2, 10], (s) => (s < 0.95 ? `${two(s * 1000)} m` : `${two(s)} km`), (v) => count(two(v))),
        caption: `For a search within ${RADIUS} km and ${DENSITY} drivers per square kilometre, evenly spread. Of these, ${count(Math.PI * RADIUS * RADIUS * DENSITY)} are within reach. Small cells mean many lookups, large ones much reading for nothing. A side between a quarter of the radius and the whole radius is a good start.`,
      },
    ],
    atTenX: `${count((10 * DRIVERS) / EVERY)} updates per second are too much for one machine that also answers searches. Split **by region**, so that a search asks one machine, or two at a border. If you spread the cells evenly by a hash instead, each search asks many machines, but no machine gets the whole centre. Both are used. Large cells that share a machine are a compromise.

In the centre, do not read everyone: stop once you have enough candidates, starting with the nearest cells. Then ask a route service for the real driving time of the best twenty. The nearest driver may be across the river.`,
    interviewSignal: `Name the trap before you are asked: "I look up the cell and its neighbours, since the customer may stand at a border. Then I check the distance."

- **SDE II:** explains why two ordinary indexes do not help, and describes cells with neighbours.
- **Senior:** picks the cell size from the radius, and treats moving drivers and fixed restaurants differently.
- **Staff:** splits by region, handles a full stadium, and says what happens at borders and after a crash.`,
    mistakes: `- To trust the prefix of a geohash. Two points some ${14} m apart at the meridian of Greenwich are in \`${WEST}\` and \`${EAST}\`: ${sharedPrefix(WEST, EAST) === 0 ? "not one letter is the same" : "nearly the same"}.
- To write every position into the main database. Only trips and payments belong there.
- To compute distances with degrees as if the earth were flat. One degree of longitude is about 111 km at the equator and half of that at 60 degrees north.`,
    furtherReading: "The documentation of S2 (squares on a sphere) and of H3 (hexagons) explains how such cells are built in practice.",
  },
  {
    id: "data-sketches",
    level: "H13",
    title: "Can a few kilobytes count millions?",
    oneLiner: "If a small error is fine, a sketch counts different users in 12 KB, and sketches of several days can be merged.",
    cardTopic: "H13.sketches",
    requirement: `A video site has **${count(VIEWS / 1e6)} million views** per day of ${count(VIDEOS / 1e6)} million videos. The page for authors should show how many **different people** watched a video: today, this week, this month.

An error of one or two percent is fine there. The authors are paid by views, and that count is kept elsewhere and exactly.`,
    predict: {
      question: `On each of seven days, ${count(daily / 1e6)} million different people came to the site. How many different people came in the whole week?`,
      options: [`These numbers do not tell: ${count(daily / 1e6)} to ${count((7 * daily) / 1e6)} million`, `${count((7 * daily) / 1e6)} million`, `${count(daily / 1e6)} million`, `About ${count((3.5 * daily) / 1e6)} million`],
      explain: "It may be the same people each day, or others each day. Numbers of different people cannot be added. So you have to keep more than a number for each day: the list of ids, or a sketch that can be merged.",
    },
    options: [
      { name: "Keep all ids", how: "A set per video and day. Its size is the answer.", gain: "Exact. You can also say who it was, and remove somebody.", cost: `${ID_BYTES} bytes per viewer at least. For ${count(daily / 1e6)} million that is ${bytes(daily * ID_BYTES)}.`, pickWhen: "Small sets, or an exact answer is needed, such as for money." },
      { name: "HyperLogLog", how: `Hash each id and note, in ${count(REGISTERS)} small registers, the longest run of zeros seen. Rare runs mean many different ids.`, gain: `${bytes(sketch)} for any number of viewers. Repeats change nothing, and days can be merged.`, cost: `Typically ${share(sketchError)} off. Nobody can be looked up or removed.`, pickWhen: "How many different ones, for large numbers. It fits the popular videos." },
      { name: "Count-min sketch", how: "Several rows of counters. Each event adds one in each row, at a place given by a hash. The smallest one counts.", gain: `How often each video was seen, in ${bytes(CM.width * CM.depth * CM.cellBytes)}, without a list of videos.`, cost: `May count too much: at most ${count(cmBound.tooMuch)} of ${count(VIEWS / 1e6)} million here, with ${share(1 - cmBound.unless)} certainty.`, pickWhen: "The most frequent items of a stream. Useless for rare ones." },
      { name: "Bloom filter", how: "A field of bits. Each id sets a few of them. If one is missing, the id was never there.", gain: `About ${10} bits per id for ${share(bloomFalsePositiveRate(10, 1, 7))} false alarms.`, cost: "\"Maybe\" can be wrong, \"no\" cannot. It grows with the number of ids.", pickWhen: "To skip work for what surely does not exist." },
    ],
    decidingFactor: `**Which question, how exact, and how many counters?** One sketch of ${bytes(sketch)} is tiny. But one for each of ${count(VIDEOS / 1e6)} million videos is **${bytes(VIDEOS * sketch)} per day**. All ids of the day take **${bytes(VIEWS * ID_BYTES)}** at most. So for most videos the sketch is the larger one!

The list is smaller up to ${count(evenPoint)} viewers. So keep a list for each video, and turn it into a sketch when it grows beyond that. Several products do this by themselves.`,
    figures: [
      {
        kind: "curve",
        title: "Memory to count different viewers",
        xLabel: "different viewers",
        yLabel: "memory",
        xLog: true,
        yLog: true,
        xTicks: [[1, "1"], [100, "100"], [1e4, "10k"], [1e6, "1M"], [1e8, "100M"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        yTicks: [[1, "1 B"], [1e3, "1 KB"], [1e6, "1 MB"], [1e9, "1 GB"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        series: MEMORY,
        ...printCurve(MEMORY, [1, 100, 10_000, 1e6, 1e8], count, bytes),
        caption: `${ID_BYTES} bytes per id without any overhead; real sets need several times as much. The bits are for ${count(USERS / 1e6)} million known users. The sketch has ${count(REGISTERS)} registers of 6 bits, and a typical error of ${share(sketchError)}.`,
      },
      {
        kind: "bars",
        title: "Different people in one week",
        unit: "million people",
        parts: ["Reported"],
        rows: [
          { label: "Seven daily numbers added", values: [(7 * daily) / 1e6], text: `${count((7 * daily) / 1e6)} million`, note: "More than there are users" },
          { label: "All ids, repeats removed", values: [week / 1e6], text: `${count(week / 1e6)} million`, note: `Exact, from ${bytes(7 * daily * ID_BYTES)} of ids` },
          { label: "Seven sketches merged", values: [week / 1e6], text: `${count(week / 1e6)} million`, note: `Typically within ${two((week * sketchError) / 1e6)} million, from ${bytes(7 * sketch)}` },
        ],
        caption: `For ${count(USERS / 1e6)} million users, of whom each comes on any day with a chance of ${pct(DAILY)}, independently. Real people have habits, and the real number is lower. To merge, take the larger value of each register. An id that came on two days leaves the same trace twice.`,
      },
      {
        kind: "matrix",
        title: "Which one answers which question?",
        rowHeader: "Question",
        columns: ["Set of ids", "HyperLogLog", "Count-min", "Bloom filter"],
        rows: [
          { label: "How many different ones?", cells: [good("exact"), good("about"), weak("no"), weak("only roughly")] },
          { label: "How often did this one come?", cells: [weak("needs counters"), weak("no"), good("never too few"), weak("no")] },
          { label: "Was this one there?", cells: [good("exact"), weak("no"), good("zero is certain"), good("no is certain")] },
          { label: "Both days together?", cells: [good("union"), good("merge"), good("add the counters"), good("join the bits")] },
          { label: "Remove one id", cells: [good("yes"), weak("no"), weak("only if its count is known"), weak("no")] },
        ],
        caption: "Two sketches can only be merged if they have the same size and use the same hash.",
      },
    ],
    atTenX: `With ten times the views, a full-grown sketch stays at ${bytes(sketch)}. That is its whole point. The exact lists grow to ${bytes(10 * VIEWS * ID_BYTES)} per day.

Each server can fill its own sketches, and they are merged once a minute. No counter is fought over, and no lock is needed.

Keep the raw events in cheap storage as well. Then a new question, such as viewers by country, can still be answered for last month.`,
    interviewSignal: `Ask for the error first: "May the number of viewers be off by one percent? Then a HyperLogLog per video is enough, and I merge the days for the week."

- **SDE II:** knows a Bloom filter and a HyperLogLog, and which of them may say what wrongly.
- **Senior:** estimates the memory for all counters and not for one, and sees that small sets are better kept exactly.
- **Staff:** separates numbers for a chart from numbers for money, and keeps the events so that both can be checked.`,
    mistakes: `- To add up numbers of different users, over days, countries or devices.
- To subtract sketches. "Yesterday's users who did not come today" needs the union and the two days, and the errors add up: a small result can be all error.
- To pay or to block people on the basis of an estimate.`,
  },
  {
    id: "data-windows",
    level: "H13",
    title: "When is the number for an hour final?",
    oneLiner: "I count by the time of the event, show an early number, and correct it until the late events are in.",
    cardTopic: "H13.pipelines",
    requirement: `An advertising platform gets **${count(CLICKS)} clicks per second**. Customers see their clicks per hour on a dashboard, and pay by the same numbers at the end of the month.

Most clicks arrive after about 2 seconds. But **${pct(OFFLINE)}** come from phones without a connection, and arrive ${span(DELAYS[1].mean)} late on average. The dashboard may be a minute behind. On the invoice, at most **${share(ALLOWED)}** of the clicks may be missing.`,
    predict: {
      question: `You count the clicks between 10:00 and 11:00. How long after 11:00 do you have to wait until at most ${share(ALLOWED)} of them are missing?`,
      options: [`About ${span(longWait)}`, "About 2 seconds", "About 1 minute", "About 30 minutes"],
      explain: `Right at 11:00, ${share(missing(0))} are missing, nearly all from the phones without a connection. Every further ${span(DELAYS[1].mean)} only takes that down to about a third. So the few late ones decide, and not the many fast ones.`,
    },
    options: [
      { name: "Count by arrival", how: "Each click counts for the hour in which the server sees it.", gain: "Simple. Every number is final at once.", cost: "After a fault, the clicks of the morning show up in the afternoon. A second run gives other numbers.", pickWhen: "You watch the load of your own servers." },
      { name: "Wait, then close", how: "Count by the time of the click. Close the hour when a watermark says that the rest has probably arrived.", gain: "Each number is published once.", cost: "Either late or incomplete. What comes after the end is thrown away.", pickWhen: "The result starts something that cannot be undone, such as sending a message." },
      { name: "Show early, correct later", how: "Publish at once, and again whenever late clicks arrive. Keep the state of an hour for a day.", gain: "Fast and, in the end, complete.", cost: "Numbers change. Whoever reads them must be able to replace an old one.", pickWhen: "Dashboards, and invoices at the end of the month. It fits here." },
      { name: "Batch at night", how: "Keep all clicks in files. A job counts the whole day once.", gain: "Simple to run again after a bug. Cheap, since it runs when machines are idle.", cost: "Nobody sees anything before the next morning.", pickWhen: "Reports for which a day is early enough, and as a check of the stream." },
    ],
    decidingFactor: `**What does somebody do with the first number, and may it change?** A chart may change. An invoice may not, but it has until the end of the month. So both can live on the same pipeline, if it corrects itself.

If nobody looks before tomorrow, take the batch. It has fewer parts that break at night. A full day is ${bytes(dayBytes)} here, and one machine that reads 100 MB per second is through in ${span(batchScan(dayBytes, 1, READ))}.`,
    figures: [
      {
        kind: "matrix",
        title: "Five ways to count the clicks of an hour",
        rowHeader: "Design",
        columns: ["First number", "On the invoice", "Same result in a second run"],
        rows: WINDOW_ROWS,
        caption: `A tick in the first column means within a minute, and in the second at most ${share(ALLOWED)}. The batch is shown for the last hour of the day, which has the least time. A machine that stands still for a while makes all rows worse.`,
      },
      {
        kind: "curve",
        title: "What is missing after a while",
        xLabel: "wait after the end of the window",
        yLabel: "share of the clicks",
        xLog: true,
        yLog: true,
        xTicks: [[1, "1 s"], [60, "1 min"], [600, "10 min"], [3 * HOUR, "3 h"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        yTicks: [[0.0001, "1 ppm"], [0.01, "0.01 %"], [1, "1 %"], [10, "10 %"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        series: LATE,
        ...printCurve(LATE, [1, MINUTE, 10 * MINUTE, HOUR, 3 * HOUR], span, (v) => `${two(v)} %`),
        caption: `Delays are exponential with a mean of 2 s, or ${span(DELAYS[1].mean)} for ${pct(OFFLINE)} of the clicks. The first seconds help a little, then nothing happens for minutes. Long windows miss less, because most of their clicks had time to arrive. 1 ppm is one click in a million.`,
      },
    ],
    atTenX: `At ${count(10 * CLICKS)} clicks per second, a day is ${bytes(10 * dayBytes)}. One machine would read for ${span(batchScan(10 * dayBytes, 1, READ))}, and ${WORKERS} machines for ${span(batchScan(10 * dayBytes, WORKERS, READ))}. Reading splits well. Bringing all clicks of one customer together does not: one huge customer keeps one machine busy while the others wait. Count on each machine first, and then add up the partial counts.

The stream needs the same trick, and it must survive a crash: it saves its counters and its position in the log together, and goes on from there.`,
    interviewSignal: `Separate the two times at once: "I count by the time of the click and not of its arrival. The dashboard shows an early number, and I correct it for a day."

- **SDE II:** knows windows, and the difference between the time of an event and the time of its processing.
- **Senior:** asks how late events can be, chooses the wait with numbers, and counts a click that is sent twice only once, by its id.
- **Staff:** runs stream and batch from the same stored events, compares their results, and says which one counts for money.`,
    mistakes: `- To trust the clock of a phone without limits. Refuse times in the future, and note the arrival as well.
- A watermark that waits for the slowest source. One silent partition then stops all results, so leave idle sources out.
- Two programs for the same number, one for the stream and one for the batch, that slowly drift apart.`,
  },
];
