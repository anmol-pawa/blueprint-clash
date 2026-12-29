import { printCurve, type SystemLesson } from "@/lib/lessons/system";
import { exploreIdempotency, type KeyDesign, type KeyEvent } from "@/lib/sim/idempotency";
import { entriesForExport, entriesForPage, walkPages, type Paging, type WalkSpec } from "@/lib/sim/pagination";
import { fixedWindowPoisson, maxAdmittedInSpan, slidingLogPoisson, tokenBucketPoisson, type Limiter } from "@/lib/sim/rateLimit";
import { denyListSize, loginCalls } from "@/lib/sim/tokenLife";

/**
 * API Forge lessons (CURRICULUM H9). Original wording. Every figure and every number in the text that a model can
 * produce comes from a solver; `tests/api-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const short = (v: number) => (v >= 1e9 ? `${count(v / 1e9)} billion` : v >= 1e6 ? `${count(v / 1e6)} M` : v >= 1e4 ? `${count(v / 1e3)} K` : count(v));
const rounded = (v: number) => count(Number(v.toPrecision(2)));
const span = (s: number) => (s < 60 ? `${s} s` : s < 3_600 ? `${s / 60} min` : s === 3_600 ? "1 hour" : `${s / 3_600} hours`);
/** For running text, where "15 min" would look clipped. */
const inWords = (s: number) => (s < 60 ? `${s} seconds` : `${s / 60} minutes`);
const good = (text: string) => ({ ok: true, text }), weak = (text: string) => ({ ok: false, text });

// ---- Idempotency -------------------------------------------------------------------------------------------
const PAYMENTS = 100, LOST_ONE_IN = 500, DAY = 86_400, RESULT_BYTES = 1_000;
const doubles = (PAYMENTS / LOST_ONE_IN) * DAY;
const KEY_TEXT = { missing: "not there", claimed: "no result yet", finished: "with result" } as const;
const keyRun = (label: string, events: KeyEvent[], fault: "twice" | "stuck", verdict: string) => {
  const stores = (e: Pick<KeyEvent, "charges" | "key" | "answered">, end: boolean) => [
    { name: "Charges", value: String(e.charges), ...(e.charges > 1 ? { bad: true } : {}) },
    { name: "Key", value: KEY_TEXT[e.key] },
    { name: "Client knows", value: e.answered ? "yes" : "no", ...(end && fault === "stuck" ? { bad: true } : {}) },
  ];
  return { label, start: stores({ charges: 0, key: "missing", answered: false }, false), events: events.map((e, i) => ({ actor: e.actor, text: e.text, stores: stores(e, i === events.length - 1) })), verdict };
};
const KEY_DESIGNS: [string, KeyDesign][] = [
  ["No key", "none"],
  ["Look for the key, charge, store it", "check-first"],
  ["Insert the key first", "claim"],
  ["Insert first, claim runs out", "claim-expires"],
  ["The same, and pass the key on", "claim-expires-pass-key"],
  ["One transaction (own database only)", "one-transaction"],
];
const keyCells = (d: KeyDesign) => {
  const r = exploreIdempotency(d);
  return [r.twiceRuns, r.stuckRuns].map((n) => (n > 0 ? weak("can happen") : good("never")));
};

// ---- Paging ------------------------------------------------------------------------------------------------
const PAGE = 20, READ = 10, ARRIVE = 6, CLOSED = 5, GROUP = 8, DEEP = 5_000, ROWS = 10_000_000, EXPORT_PAGE = 1_000;
const WALK: WalkSpec = { rows: 1_000, page: PAGE, pages: READ };
const feed = walkPages("offset", { ...WALK, arrivals: ARRIVE });
const PAGINGS: [string, Paging][] = [["Offset", "offset"], ["Cursor on the time", "cursor-time"], ["Cursor on time and id", "cursor-time-id"]];
const walkCell = (how: Paging, change: Partial<WalkSpec>) => {
  const r = walkPages(how, { ...WALK, ...change });
  return r.repeated > 0 ? weak(`${r.repeated} shown twice`) : r.missed > 0 ? weak(`${r.missed} missed`) : good("all fine");
};
const PAGE_NUMBERS = Array.from({ length: 21 }, (_, i) => Math.round(10 ** (i / 5)));
const DEPTH = ([["Offset", "offset"], ["Cursor", "cursor-time-id"]] as const).map(([label, how]) => ({ label, points: PAGE_NUMBERS.map((n): [number, number] => [n, entriesForPage(how, n, PAGE)]) }));

// ---- Rate limits -------------------------------------------------------------------------------------------
const LIMIT = 100, WINDOW = 60, BUCKET = 20, GATEWAYS = 5, CLIENTS = 1_000_000, NUMBER_BYTES = 8;
const refill = LIMIT / WINDOW;
const LIMITERS: [string, Limiter, number, string][] = [
  ["Fixed window", { kind: "fixedWindow", limit: LIMIT, window: WINDOW }, 2, "the end of one minute and the start of the next"],
  ["Sliding counter", { kind: "slidingCounter", limit: LIMIT, window: WINDOW }, 3, "the last minute counts in part"],
  ["Sliding log", { kind: "slidingLog", limit: LIMIT, window: WINDOW }, LIMIT, "a whole minute's worth at once"],
  [`Token bucket of ${BUCKET}`, { kind: "tokenBucket", capacity: BUCKET, refillRate: refill }, 2, "the bucket, and what drips in"],
];
const inOneSecond = LIMITERS.map(([, l]) => maxAdmittedInSpan(l, 1));
const OFFERED = Array.from({ length: 31 }, (_, i) => 50 + i * 5);
const refused = (label: string, p: (rate: number) => number) => ({ label, points: OFFERED.map((pct): [number, number] => [pct, 100 * p((pct / 100) * refill)]) });
const REFUSALS = [
  refused("Fixed window", (r) => fixedWindowPoisson(r, LIMIT, WINDOW).rejectProbability),
  refused("Sliding log", (r) => slidingLogPoisson(r, LIMIT, WINDOW).rejectProbability),
  refused(`Token bucket of ${BUCKET}`, (r) => tokenBucketPoisson(r, refill, BUCKET).rejectProbability),
  refused("Token bucket of 5", (r) => tokenBucketPoisson(r, refill, 5).rejectProbability),
];
const refusedAt = (series: number, pct: number) => REFUSALS[series].points.find((p) => p[0] === pct)![1];
const percent = (v: number) => (v < 0.05 ? "under 0.1 %" : `${Number(v.toPrecision(2))} %`);

// ---- Sessions and tokens -----------------------------------------------------------------------------------
const USERS = 2_000_000, EVERY = 10, GATES = 20, LIFE = 900, LOCKS = 3, PULL = 5;
const calls = (hold: number, copies = 1, users = USERS) => loginCalls({ users, requestsPerUser: 1 / EVERY, hold, copies });
const HOLDS = [...new Set([...Array.from({ length: 21 }, (_, i) => Math.round(10 ** (i / 4))), 60, LIFE, 3_600, DAY])].filter((h) => h <= DAY).sort((a, b) => a - b);
const LOGIN = [
  { label: "Ask on every request", points: HOLDS.map((h): [number, number] => [h, calls(0)]) },
  { label: `Copy in each of ${GATES} gateways`, points: HOLDS.map((h): [number, number] => [h, calls(h, GATES)]) },
  { label: "Signed token", points: HOLDS.map((h): [number, number] => [h, calls(h)]) },
];

export const API_FORGE_LESSONS: SystemLesson[] = [
  {
    id: "api-idempotency",
    level: "H9",
    title: "Did I pay? Making a request safe to repeat",
    oneLiner: "The client sends the same key again. I store the key before I act, and pass it on to whoever takes the money.",
    cardTopic: "H9.key",
    requirement: `A shop's API takes **${PAYMENTS} payments per second**. It charges the card through a payment company. In 1 of ${LOST_ONE_IN} payments the card is charged, but the answer never reaches the client: a timeout, a lost connection, a crashed server.

The client cannot tell this from a payment that never happened, so it tries again. **Nobody may pay twice**, and every client must find out in the end whether it has paid.`,
    predict: {
      question: "The client sends the same key with each try. The server looks for the key, charges the card if it is not there, and then stores it. Is every customer charged only once?",
      options: ["No: two tries can both look before either stores", "Yes: the second try always finds the key", "Yes, as long as no server crashes", "No, but only if two customers pick the same key"],
      explain: `The second try can arrive while the first is still busy with the charge. It finds no key, and charges as well. A crash between charging and storing has the same effect. Looking first and storing later leaves a gap, and with ${count(doubles)} lost answers per day somebody will hit it.`,
    },
    options: [
      { name: "Make it naturally repeatable", how: "Let the client choose the id: PUT /payments/{id}. Or set a value instead of adding to it.", gain: "No extra table. The second try meets the same record.", cost: "The insert must still come before the charge, so the same care is needed as with a key.", pickWhen: "The request creates or sets one thing that has an id. Look for this first." },
      { name: "Key and effect in one transaction", how: "Insert the key, make the change and store the answer in one transaction.", gain: "Simple and complete: all of it is there, or nothing.", cost: "Works only for effects in the same database. A charge at another company is not one.", pickWhen: "Orders, bookings and balances that you store yourself." },
      { name: "Insert the key first, and pass it on", how: "Insert the key under a unique index, then charge with the same key, then store the answer. A claim without an answer runs out after a while, and the next try may go on.", gain: "Correct with a second system in the middle, even after a crash.", cost: "Several states to handle, and it needs a partner who accepts keys too.", pickWhen: "The effect is outside your database. It fits here." },
      { name: "Allow doubles, and repair them", how: "Compare your list with the payment company's every night, and refund what is there twice.", gain: "Also finds faults that nobody thought of.", cost: "Customers see the double charge first. Some of them will call.", pickWhen: "The partner accepts no keys. Useful as a safety net in every design." },
    ],
    decidingFactor: `**Is the effect inside your own database?** If it is, one transaction is the whole solution. If not, there is always a moment when the effect has happened and you have not yet written it down. No order of the steps removes that moment. Only the **other side** can, by recognising the key.

If the partner cannot, choose your fault: a claim that never runs out may leave a client without an answer, and one that does run out may charge twice. For money, stop and let a person or a nightly comparison decide.`,
    figures: [
      {
        kind: "race",
        title: "Step through two designs that fail",
        runs: [
          keyRun("Look first, store later", exploreIdempotency("check-first").twice!, "twice", "Two charges, and the client is told \"paid\" once. Only the customer's bank statement shows it."),
          keyRun("Insert first, never expires", exploreIdempotency("claim").stuck!, "stuck", "The key is taken by a server that no longer exists. Every further try is told to wait, for ever."),
        ],
        caption: "Each is a shortest run that goes wrong, found by trying every order of the steps with up to three tries and at most one crash.",
      },
      {
        kind: "matrix",
        title: "What can go wrong?",
        rowHeader: "Design",
        columns: ["Charged twice", "Client never finds out"],
        rows: KEY_DESIGNS.map(([label, d]) => ({ label, cells: keyCells(d) })),
        caption: "Every order was checked. The last try comes much later, when all claims have run out. The payment company is assumed to charge only once per key. Payments that are refused are not part of the model.",
      },
    ],
    atTenX: `At ${count(10 * PAYMENTS)} payments per second, keys kept for a day are ${count((10 * PAYMENTS * DAY) / 1e6)} million rows. With ${RESULT_BYTES / 1_000} KB of stored answer each, that is ${count((10 * PAYMENTS * DAY * RESULT_BYTES) / 1e9)} GB. Store them by day, so that old ones can be dropped as a whole, and keep them longer than any client goes on trying.

With several database shards, the key must live on the **same shard** as the payment, or the transaction no longer covers both. And a key in a cache that may lose its memory is no protection: when it forgets, customers pay twice.`,
    interviewSignal: `Say where the gap is: "After the charge and before my commit, a crash loses the knowledge. So I store the key first, and send the same key to the payment company."

- **SDE II:** knows that POST is not safe to repeat, and adds a key with a unique index.
- **Senior:** handles two tries at the same time and a crash in the middle, and answers a repeated key with the stored result.
- **Staff:** follows the key through every system that it touches, and adds a comparison with the partner for the faults that are left.`,
    mistakes: `- A new key for each try. The key belongs to the **intention** "pay this order", so the client creates it once, before the first try.
- Not comparing the content. The same key with another amount is a fault in the client: answer with an error, and not with the old result.
- Storing a temporary error under the key. Then every later try gets that error back, although it would work by now.`,
    furtherReading: "The public API documentation of large payment companies describes how they treat keys, how long they keep them, and what they do with different content.",
  },
  {
    id: "api-paging",
    level: "H9",
    title: "Page by page, while the list changes",
    oneLiner: "I page with a cursor made of the sort column and the id. Offsets repeat rows, lose rows, and get slower with each page.",
    cardTopic: "H9.page",
    requirement: `An app shows a feed, newest first, **${PAGE} posts per page**. In a busy hour, **${ARRIVE} new posts** arrive while a reader looks at one page.

The same API is used by partners to export **${count(ROWS / 1e6)} million orders** in pages of ${count(EXPORT_PAGE)}.`,
    predict: {
      question: `The API uses offsets: page 2 skips ${PAGE} posts, page 3 skips ${2 * PAGE}. A reader looks at ${READ} pages. How many of the ${READ * PAGE} posts shown are repeats?`,
      options: [String(feed.repeated), "0", String(ARRIVE), String(READ * PAGE / 2)],
      explain: `Each time ${ARRIVE} posts arrive at the top, everything moves down by ${ARRIVE}. The next page then starts with the last ${ARRIVE} posts of the one before. That happens at each of the ${READ - 1} page turns.`,
    },
    options: [
      { name: "Offset and limit", how: "Skip n rows and return the next ones.", gain: "Easy. Readers can jump to page 7, and you can show how many pages there are.", cost: "Rows repeat or get lost when the list changes. The database reads all rows that it skips.", pickWhen: "Small lists that rarely change, such as an admin table." },
      { name: "Cursor on sort column and id", how: "Return a cursor with the last row's time and id. The next page is \"older than that\".", gain: "Nothing repeats, nothing is lost, and each page costs the same.", cost: "Only next and previous, no jump to page 7. Needs an index in exactly this order.", pickWhen: "Feeds, exports, and any long list. It fits both uses here." },
      { name: "Freeze the list", how: "Store the list of ids at the first request, and page through that.", gain: "The reader sees one moment in time, and may jump to any page.", cost: "Memory for each reader, and you must decide how long to keep it.", pickWhen: "Search results by relevance, where scores change all the time." },
      { name: "Export as a job", how: "The partner asks for an export, and later fetches a finished file.", gain: "One pass through the data, at a quiet time, on a replica.", cost: "Not immediate. You need a job, a store for files, and a way to say that it is ready.", pickWhen: "Somebody wants everything. For millions of rows, offer this beside the pages." },
    ],
    decidingFactor: `**Does anybody need to jump to page 7?** In a feed or an export nobody does, so the cursor costs nothing that is missed. In a small table for the office, people do, and offsets are fine.

The cursor needs a **unique** order. Many rows can have the same time: imports write thousands within a second. With the time alone, a page that ends in the middle of such a group loses the rest of it. Adding the id settles which row comes first.`,
    figures: [
      {
        kind: "matrix",
        title: `After ${READ} pages of ${PAGE}`,
        rowHeader: "Paging by",
        columns: [`${ARRIVE} new rows per page turn`, `${CLOSED} shown rows deleted per turn`, `${GROUP} rows share each time`],
        rows: PAGINGS.map(([label, how]) => ({ label, cells: [walkCell(how, { arrivals: ARRIVE }), walkCell(how, { deletions: CLOSED }), walkCell(how, { sameTime: GROUP })] })),
        caption: "Played on a real list, sorted by time and then id. In the third column nothing changes while the reader pages. Deleting stands for anything that takes rows out of the list, such as closing a ticket in a list of open tickets.",
      },
      {
        kind: "curve",
        title: "Index entries read for one page",
        xLabel: "page number",
        yLabel: "entries",
        xLog: true,
        yLog: true,
        xTicks: [1, 10, 100, 1_000, 10_000].map((at) => ({ at, label: count(at) })),
        yTicks: [10, 100, 1_000, 10_000, 100_000, 1_000_000].map((at) => ({ at, label: short(at) })),
        series: DEPTH,
        ...printCurve(DEPTH, [1, 10, 100, 1_000, 10_000], count, count),
        caption: `${PAGE} rows per page, with an index in the order of the list. Skipping is not free: the database walks past each entry. Page ${count(DEEP)} means ${count(entriesForPage("offset", DEEP, PAGE))} entries for ${PAGE} rows.`,
      },
    ],
    atTenX: `An export of ${count(ROWS / 1e6)} million rows with offsets reads **${short(entriesForExport("offset", ROWS, EXPORT_PAGE))} index entries**, because each page begins at the top again. The cursor reads ${short(entriesForExport("cursor-time-id", ROWS, EXPORT_PAGE))}. With ten times the rows, the offset export takes a **hundred** times as much work, and the cursor ten times.

So set a largest page size, and refuse deep offsets before a partner's script finds them. If the list is spread over shards, a cursor still works: ask every shard for the next ${PAGE} after it, and merge.`,
    interviewSignal: `Give the reason with the choice: "The feed changes while people scroll, so I use a cursor of created time and id. It also keeps page 1,000 as cheap as page 1."

- **SDE II:** pages every list, sets a largest page size, and knows both ways.
- **Senior:** adds the id as a tie-breaker, matches the index to the order, and explains what happens to rows that move.
- **Staff:** keeps the cursor opaque so that its content may change later, and offers partners an export or a stream of changes instead of millions of pages.`,
    mistakes: `- Sorting by something that changes, such as "last updated". A row that is updated moves to the top, and the reader misses it. That is the fault of the order, and no cursor repairs it.
- Showing the total on every page. Counting ${count(ROWS / 1e6)} million rows can cost more than the page itself. "More than 1,000" is often enough.
- Letting clients build cursors themselves. Encode it, and say that its content may change.`,
  },
  {
    id: "api-rate-limit",
    level: "H9",
    title: `${LIMIT} requests per minute: what exactly does that allow?`,
    oneLiner: "I say how large a burst may be and how fast it refills. That is a token bucket, and it needs two numbers per client.",
    cardTopic: "H9.limit",
    requirement: `A public API allows each client **${LIMIT} requests per minute**. There are ${count(CLIENTS / 1e6)} million clients, and ${GATEWAYS} gateways share the traffic.

The limit protects the service from a client with a fault in a loop. It should not annoy honest clients, who send requests at irregular moments and stay below the limit on average.`,
    predict: {
      question: `The first version counts requests per client and starts again from 0 at each full minute. How many requests can one client get through within a single second?`,
      options: [String(inOneSecond[0]), String(LIMIT), "2", count(LIMIT * 60)],
      explain: `It sends ${LIMIT} at the end of a minute, and ${LIMIT} more right after the counter has gone back to 0. Both minutes are within the limit. The rule holds for minutes on the clock, and not for any 60 seconds in a row.`,
    },
    options: [
      { name: "Fixed window", how: "One counter per client and minute. Refuse when it is above the limit.", gain: "One step in the store, and easy to explain.", cost: "Twice the limit around the full minute, and all waiting clients come back at the same moment.", pickWhen: "Quotas per day or month, where a burst does no harm." },
      { name: "Sliding log", how: `Store the time of each accepted request, and count those of the last ${WINDOW} seconds.`, gain: "Exact: never more than the limit in any minute.", cost: `${LIMIT} times per client: up to ${count((CLIENTS * LIMIT * NUMBER_BYTES) / 1e6)} MB for all clients.`, pickWhen: "Small limits that must be exact, such as 5 login attempts." },
      { name: "Sliding counter", how: "Keep the counters of this minute and the last. Count the last one in part, as far as it still overlaps.", gain: "Close to the log, with three numbers.", cost: "An estimate: it assumes that the last minute's requests were spread evenly.", pickWhen: "The rule is \"per minute\", and you have many clients." },
      { name: "Token bucket", how: `A bucket holds ${BUCKET} tokens and gets a new one every ${Number((1 / refill).toFixed(1))} seconds. Each request takes one.`, gain: "Burst and average are set separately. Two numbers per client.", cost: "Two settings to explain. In a first minute a client gets bucket and refill together.", pickWhen: "Protecting a service from bursts while honest clients stay undisturbed. It fits here." },
    ],
    decidingFactor: `**What must not happen: too much in one second, or too much in one month?** A service falls over from a burst, so limit the burst and choose a token bucket. A bill is about the total, so a simple counter per day or month is right.

Then set the size of the bucket by the honest clients. With random gaps, a client that uses 90 % of its limit is refused ${percent(refusedAt(3, 90))} of the time with a bucket of 5, and ${percent(refusedAt(2, 90))} with a bucket of ${BUCKET}.`,
    figures: [
      {
        kind: "bars",
        title: "The most that gets through in one second",
        unit: `requests, with a limit of ${LIMIT} per minute`,
        parts: ["Requests"],
        rows: LIMITERS.map(([label, , , note], i) => ({ label, values: [inOneSecond[i]], text: String(inOneSecond[i]), note })),
        caption: `The worst case for each limiter, after a quiet minute. All four allow ${LIMIT} per minute in the long run. A bucket of ${LIMIT} would let ${maxAdmittedInSpan({ kind: "tokenBucket", capacity: LIMIT, refillRate: refill }, 1)} through.`,
      },
      {
        kind: "curve",
        title: "How often is an honest client refused?",
        xLabel: "requests sent, in % of the limit",
        yLabel: "refused, %",
        xLog: false,
        yLog: false,
        xTicks: [50, 100, 150, 200].map((at) => ({ at, label: `${at} %` })),
        yTicks: [0, 10, 20, 30, 40, 50, 60].map((at) => ({ at, label: `${at} %` })),
        series: REFUSALS,
        ...printCurve(REFUSALS, [70, 90, 100, 150], (v) => `${v} %`, percent),
        caption: "Requests come at random moments, and refused ones are not sent again. Far above the limit all four are alike: they let the limit through. They differ just below it, where honest clients are. Real clients come in bursts more often than this, so be more generous.",
      },
    ],
    atTenX: `The hard part is that ${GATEWAYS} gateways have to share one count. If each allows the full limit, a client gets up to ${count(GATEWAYS * LIMIT)} per minute. If each allows a fifth, a client whose connection stays on one gateway gets only ${LIMIT / GATEWAYS}.

So the count goes into a shared store in memory, which reads and changes it in **one step**. That is a round trip for every request, and one more thing that can fail. Decide beforehand: when the store is down, let requests pass (usual for an API that has other protection) or refuse them (usual for login attempts). With ten times the traffic, let each gateway fetch tokens in small portions, and accept a small error.`,
    interviewSignal: `Ask what the limit is for, then name both numbers: "It protects the service from bursts. A token bucket with ${BUCKET} tokens, refilled at ${LIMIT} per minute, per API key."

- **SDE II:** knows two algorithms and the problem at the full minute, and answers 429 with \`Retry-After\`.
- **Senior:** handles many gateways, updates in one step, and says what happens when the store is down.
- **Staff:** separates limits for fairness, protection and billing, and adds limits by cost, because one search can be worth a thousand small reads.`,
    mistakes: `- Reading the counter, adding 1 in the gateway, and writing it back. Two gateways do that at once, and one request is not counted.
- Limiting by IP address only. A whole office can share one address, and an attacker can have thousands.
- Refusing without saying when to come back. Clients then try again at once. Send \`Retry-After\`, and let them add a random delay.`,
  },
  {
    id: "api-sessions",
    level: "H9",
    title: "Session or token: how fast can you lock someone out?",
    oneLiner: "A signed token is a cached answer. Its lifetime is the time that a locked account can go on, so I choose that first.",
    cardTopic: "H9.auth",
    requirement: `A product has **${count(USERS / 1e6)} million active users**, and each sends a request every ${EVERY} seconds: ${count(USERS / EVERY)} per second. They pass through ${GATES} gateways to many services, and each service must know who is asking.

About ${LOCKS} accounts per second are locked, or log out everywhere, for example after a stolen phone. Support has promised that a locked account stops working **within ${inWords(LIFE)}**.`,
    predict: {
      question: `Users get a signed token that is good for ${inWords(LIFE)}. Every service can check it without asking anybody. When it runs out, the next request first gets a new one from the login service. How many calls per second does the login service get?`,
      options: [`About ${rounded(calls(LIFE))}`, `About ${rounded(calls(0))}`, `About ${rounded(calls(LIFE, GATES))}`, "About 130"],
      explain: `Each user needs a new token about every ${LIFE} seconds, plus the ${EVERY} seconds or so until the next request: ${count(USERS / 1e6)} million / ${LIFE + EVERY}. Asking on every request would mean ${count(calls(0))} calls. The price is that a locked account goes on until its token runs out.`,
    },
    options: [
      { name: "Session id, asked every time", how: "The cookie holds a random id. Each request looks it up in a shared store.", gain: "Locking works at once, and the session can hold anything.", cost: `${count(calls(0))} lookups per second, and nobody gets in while the store is down.`, pickWhen: "One application with its own store. The simplest choice for most products." },
      { name: "Session id, kept by the gateway", how: "Each gateway remembers the answer for a while.", gain: "Same cookie, fewer lookups, nothing for the clients to do.", cost: `Each of the ${GATES} gateways needs its own copy, so ${inWords(LIFE)} still mean ${rounded(calls(LIFE, GATES))} calls per second.`, pickWhen: "A delay of some seconds is fine, and you want to keep simple sessions." },
      { name: "Short token and refresh token", how: `A signed token for ${inWords(LIFE)}, and a long-lived secret that is only ever sent to the login service, to get the next one.`, gain: `Services check the signature by themselves. ${rounded(calls(LIFE))} calls per second.`, cost: "A locked account goes on until the token runs out. More parts: keys, their rotation, refreshing in every client.", pickWhen: "Many services, or other companies' clients. It fits here." },
      { name: "Token and deny list", how: `Gateways fetch the list of locked tokens every ${PULL} seconds.`, gain: `Locked within about ${inWords(PULL)}. The list holds only about ${rounded(denyListSize(LOCKS, LIFE))} entries, since a token drops off when it runs out.`, cost: "You keep state again, and must decide what to do when the list cannot be fetched.", pickWhen: "Locking must be quick, and asking on every request is too much." },
    ],
    decidingFactor: `**How long may a locked account go on?** Zero seconds means asking on every request, whatever the format of the token. Some minutes allow a signed token. Here ${inWords(LIFE)} are promised, so a token of ${inWords(LIFE)} just fits.

If you have one application and one database, a session is less work and safer. Signed tokens pay off when **many services** have to check the same user, not because they are more modern. For single dangerous actions, such as changing the password, always ask the login service.`,
    figures: [
      {
        kind: "curve",
        title: "Calls to the login service",
        xLabel: "a copy is good for",
        yLabel: "calls per second",
        xLog: true,
        yLog: true,
        xTicks: [1, 10, 60, LIFE, DAY].map((at) => ({ at, label: span(at) })),
        yTicks: [10, 100, 1_000, 10_000, 100_000, 1_000_000].map((at) => ({ at, label: short(at) })),
        series: LOGIN,
        ...printCurve(LOGIN, [10, 60, LIFE, 3_600, DAY], (v) => (v % 60 === 0 && v <= DAY ? span(v) : v < 60 ? `${v} s` : `${count(v)} s`), rounded),
        caption: "The horizontal axis is also the longest time that a locked account can go on. Users send requests at random moments, to any gateway. The token wins over the copies because the client carries it from gateway to gateway.",
      },
      {
        kind: "matrix",
        title: "What do you get?",
        rowHeader: "Design",
        columns: ["A locked account stops", "Login service down", "Each service can check alone"],
        rows: [
          { label: "Session, asked every time", cells: [good("at once"), weak("nobody gets in"), weak("no")] },
          { label: "Token for 24 hours", cells: [weak(`within ${span(DAY)}`), good("most work on"), good("yes")] },
          { label: `Token for ${span(LIFE)}`, cells: [good(`within ${span(LIFE)}`), weak(`all out within ${span(LIFE)}`), good("yes")] },
          { label: "The same, and a deny list", cells: [good(`within about ${span(PULL)}`), weak(`all out within ${span(LIFE)}`), good("yes, with the list")] },
        ],
        caption: `"Good" in the first column means within the promised ${inWords(LIFE)}. Shorter tokens lock faster and also make you depend more on the login service.`,
      },
    ],
    atTenX: `With ${count((10 * USERS) / 1e6)} million users, refreshing means about ${rounded(calls(LIFE, 1, 10 * USERS))} calls per second, which can be spread over several servers, since users do not depend on each other. The danger is **when they come together**. After an outage of the login service all tokens have run out, and everybody refreshes at once. Vary the lifetime by a random amount, and let clients refresh a little early.

The other thing that grows is the damage of a stolen signing key: whoever has it can be anyone. Change it regularly. Publish the new public key first, then sign with it, and keep the old one until the last token signed with it has run out.`,
    interviewSignal: `Start from the promise: "Support needs a lock within ${inWords(LIFE)}. So the access token lives for ${inWords(LIFE)}, and the refresh token can be revoked in the database."

- **SDE II:** explains sessions and signed tokens, and puts them in cookies that scripts cannot read.
- **Senior:** ties the lifetime to how fast access must end, and describes refreshing and changing keys.
- **Staff:** asks whether tokens are needed at all, and plans for a stolen key and for everybody refreshing at once.`,
    mistakes: `- Putting secrets into a signed token. Anyone who holds it can read it: signed does not mean encrypted.
- Checking only the signature. Check also when it runs out, who issued it, and for **which service** it was meant. Fix the accepted algorithm in your code, and never take it from the token.
- Treating "who are you" as "you may". The token names the user. Whether that user may see **this** order must be checked for each order.`,
    furtherReading: "RFC 9700 collects the current security advice for OAuth 2.0, and RFC 8725 the advice for JSON Web Tokens.",
  },
];
