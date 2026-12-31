import { formatLatency } from "@/lib/estimation/latency";
import { printCurve, type SystemLesson } from "@/lib/lessons/system";
import { zipfPopularity } from "@/lib/sim/cache";
import { splitKey, ttlCdn } from "@/lib/sim/cdn";
import { firstByte, lastByte, slowStartRounds, type Handshake } from "@/lib/sim/connection";
import { longPolling, polling, stream, type LiveCost } from "@/lib/sim/liveUpdates";
import { anyLoss, heldUp, serialRounds, type Carrier } from "@/lib/sim/streams";
import { pct } from "../forge/shared";

/**
 * Network Heights lessons (CURRICULUM H2). Original wording. Every figure and every number in the text that a model can
 * produce comes from a solver; `tests/network-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const two = (v: number) => Number(v.toPrecision(2));
const share = (v: number) => (v === 0 ? "0 %" : v > 0 && v < 0.001 ? "under 0.1 %" : v > 0.99 && v < 1 ? "over 99 %" : pct(two(v)));
/** A smooth grid for a curve, with the values that the table lists added to it. */
const grid = (points: number[], listed: number[]) => [...new Set([...points, ...listed])].sort((a, b) => a - b);
const yes = (text = "yes") => ({ ok: true, text }), no = (text = "no") => ({ ok: false, text });

// ---- A new connection --------------------------------------------------------------------------------------
const FAR = 0.15, NEAR = 0.02, PAGE = 150_000, NEW_PER_SECOND = 200, IDLE = 60;
const EDGE_TO_ORIGIN = FAR - NEAR;
const HANDSHAKES: [string, Handshake, number, number][] = [
  ["To the origin, TCP and TLS 1.2", "tls12", FAR, 0],
  ["To the origin, TCP and TLS 1.3", "tls13", FAR, 0],
  ["To the origin, HTTP/3", "quic", FAR, 0],
  ["To the origin, connection still open", "warm", FAR, 0],
  ["To an edge nearby, which asks the origin", "tls13", NEAR, EDGE_TO_ORIGIN],
  ["To an edge nearby, which has the answer", "tls13", NEAR, 0],
];
const SIZES = grid(Array.from({ length: 91 }, (_, i) => 10 ** (i / 30)), [50, 150]); // 1 KB to 1 MB
const DOWNLOADS = ([
  ["To the origin", FAR, 0],
  ["Edge nearby, asks the origin", NEAR, EDGE_TO_ORIGIN],
  ["Edge nearby, has the answer", NEAR, 0],
] as const).map(([label, trip, behind]) => ({ label, points: SIZES.map((kb): [number, number] => [kb, lastByte("tls13", trip, kb * 1000, behind)]) }));

// ---- Live updates ------------------------------------------------------------------------------------------
const WATCHERS = 200_000, EVERY = 10, TRIP = 0.1, HOLD = 30, PER_SERVER = 100_000;
const news = { rate: 1 / EVERY, roundTrip: TRIP };
const LIVE: [string, LiveCost][] = [
  ["Poll every 2 s", polling(news, 2)],
  ["Poll every 10 s", polling(news, 10)],
  ["Long polling", longPolling(news, HOLD)],
  ["Open stream", stream(news)],
];
const poll10 = LIVE[1][1], long = LIVE[2][1];
const GAPS = grid(Array.from({ length: 84 }, (_, i) => 10 ** (i / 30)).filter((g) => g < 600), [60, 600]);
const LOADS = ([
  ["Poll every 10 s", (rate: number) => polling({ rate, roundTrip: TRIP }, 10).requests],
  ["Long polling", (rate: number) => longPolling({ rate, roundTrip: TRIP }, HOLD).requests],
  ["Open stream (messages)", (rate: number) => rate],
] as const).map(([label, f]) => ({ label, points: GAPS.map((g): [number, number] => [g, WATCHERS * f(1 / g)]) }));

// ---- CDN ---------------------------------------------------------------------------------------------------
const PRODUCTS = 5_000, SKEW = 0.9, REGIONS = 5, VIEWS = 2_000, LINKS = 50, LANGUAGES = 4;
const popularity = zipfPopularity(PRODUCTS, SKEW);
const cdn = (ttl: number, shield: boolean, variants = 1) => {
  const split = splitKey(popularity, variants);
  return ttlCdn(Array.from({ length: REGIONS }, (_, i) => ({ name: `Region ${i + 1}`, rate: VIEWS / REGIONS, popularity: split })), ttl, shield);
};
const TTLS = grid(Array.from({ length: 60 }, (_, i) => Math.round(10 ** ((i / 59) * Math.log10(3600)))), [10, 60, 600]);
const ORIGIN = [false, true].map((shield) => ({ label: shield ? "With a shield" : "Edges only", points: TTLS.map((t): [number, number] => [t, cdn(t, shield).originRate]) }));
const KEYS: [string, number][] = [["Path only", 1], ["Path and language", LANGUAGES], ["Whole address, with the campaign", LINKS]];
const MINUTE = 60;

// ---- HTTP versions -----------------------------------------------------------------------------------------
const PIECES = 30, PACKETS = 4, LOSS = 0.01, MOBILE = 0.08, BROWSER_CONNECTIONS = 6;
const page = (loss: number, answers = PIECES) => ({ answers, packets: PACKETS, loss });
const CARRIERS: [string, Carrier][] = [
  [`HTTP/1.1, ${BROWSER_CONNECTIONS} connections`, { kind: "serial", connections: BROWSER_CONNECTIONS }],
  ["HTTP/2", { kind: "one-order" }],
  ["HTTP/3", { kind: "own-order" }],
];
const LOSSES = Array.from({ length: 51 }, (_, i) => i / 1000);
const WAITING = CARRIERS.map(([label, c]) => ({ label, points: LOSSES.map((l): [number, number] => [100 * l, heldUp(c, page(l))]) }));
const at = (kind: Carrier["kind"], loss: number) => heldUp(CARRIERS.find(([, c]) => c.kind === kind)![1], page(loss));

export const NETWORK_HEIGHTS_LESSONS: SystemLesson[] = [
  {
    id: "network-connection",
    level: "H2",
    title: "Why is the first request so slow?",
    oneLiner: "Distance is paid once per round trip, so I save round trips or end the connection near the user.",
    cardTopic: "H2.transport",
    requirement: `A shop runs in **one region**. Many of its customers live on another continent, with a round trip of **${formatLatency(FAR)}**. The start page has **${PAGE / 1000} KB**, and the server needs almost no time to build it. About **${NEW_PER_SECOND} new connections per second** arrive.

These customers say that the shop is slow. The dashboard of the server says that everything is fast.`,
    predict: {
      question: `A browser opens a new HTTPS connection (TCP and TLS 1.3) over a round trip of ${formatLatency(FAR)}. When does the first byte of the answer arrive?`,
      options: ["tls13", "warm", "quic"].map((h) => `After about ${formatLatency(firstByte(h as Handshake, FAR).total)}`).concat("After about 75 ms"),
      explain: `One round trip opens the TCP connection, one agrees on the keys, and one carries the request and the start of the answer. The server only sees the last one, and measures none of the travel. A lookup in DNS may come on top.`,
    },
    options: [
      { name: "Keep connections open", how: "Reuse one connection for many requests, and keep it for a while after the last.", gain: `Every request after the first takes ${formatLatency(firstByte("warm", FAR).total)} instead of ${formatLatency(firstByte("tls13", FAR).total)}.`, cost: "Does not help the first visit. Each open connection takes some memory.", pickWhen: "Always. Between your own services it is called a connection pool." },
      { name: "Newer protocols", how: "TLS 1.3 instead of 1.2 saves one round trip. HTTP/3 saves one more.", gain: `First byte after ${formatLatency(firstByte("quic", FAR).total)} instead of ${formatLatency(firstByte("tls12", FAR).total)}, by configuration alone.`, cost: "Some networks block UDP, so HTTP/2 must stay available. The distance remains.", pickWhen: "Your balancer or CDN offers it. Then it costs little." },
      { name: "End the connection at an edge", how: "A CDN or proxy near the user takes the connection. It keeps open connections to the origin.", gain: `First byte after ${formatLatency(firstByte("tls13", NEAR, EDGE_TO_ORIGIN).total)}, even for answers that nobody may cache.`, cost: "Another company sees the traffic in plain text, and there is one more place to configure.", pickWhen: "Users are far away and the data has to stay in one region. It fits here." },
      { name: "A second region", how: "Run servers and a copy of the data near the users.", gain: "Reads need no long trip at all.", cost: "Replicated data that lags behind, writes that still travel, and twice the operations.", pickWhen: "Many requests per action must be fast, or a region may fail." },
    ],
    decidingFactor: `**How many round trips does one click cost, and how long is each?** Count both before you tune the server. Here the server could be twice as fast, and nobody would notice.

An edge shortens the round trips that only set things up. A second region also shortens those that fetch data, and it is far more expensive. So the edge comes first.`,
    figures: [
      {
        kind: "bars",
        title: "Until the first byte arrives",
        unit: "seconds",
        parts: ["TCP or QUIC", "TLS", "Request and answer"],
        rows: HANDSHAKES.map(([label, h, trip, behind]) => {
          const f = firstByte(h, trip, behind);
          return { label, values: [f.transport, f.tls, f.request], text: formatLatency(f.total) };
        }),
        caption: `The origin is ${formatLatency(FAR)} away and the edge ${formatLatency(NEAR)}, on the way to the origin (assumed). QUIC agrees on the keys while it connects. Without the lookup in DNS and the server's own time.`,
      },
      {
        kind: "curve",
        title: "Until the last byte arrives, on a new connection",
        xLabel: "size of the answer",
        yLabel: "seconds",
        xLog: true,
        yLog: false,
        xTicks: [[1, "1 KB"], [10, "10 KB"], [100, "100 KB"], [1000, "1 MB"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        yTicks: [0, 0.5, 1, 1.5].map((v) => ({ at: v, label: v === 0 ? "0" : `${v} s` })),
        series: DOWNLOADS,
        ...printCurve(DOWNLOADS, [10, 50, 150, 1000], (kb) => `${count(kb)} KB`, formatLatency),
        caption: "A new TCP connection sends 10 packets, then waits for the confirmation, then sends 20, 40 and so on (slow start). Each step costs one round trip. No packet is lost and the line is wide enough. The edge's connection to the origin is open and past this phase.",
      },
    ],
    atTenX: `With ten times the users, these times stay the same: distance is not load. What grows is the number of open connections. **${count(10 * NEW_PER_SECOND)} new ones per second**, each kept for ${formatLatency(IDLE)}, are **${count(10 * NEW_PER_SECOND * IDLE)}** open at the same time. An edge in front takes them off your servers, and needs only a few connections of its own to the origin.

If the page grows tenfold instead, to ${PAGE / 100_000} MB, it takes ${slowStartRounds(10 * PAGE)} rounds instead of ${slowStartRounds(PAGE)}. Splitting off what the first view does not need helps more than a faster server.`,
    interviewSignal: `Count aloud: "A new connection is three round trips before the first byte. At ${formatLatency(FAR)} that is almost half a second. I would end TLS at an edge near the user and keep warm connections from there to our region."

- **SDE II:** knows that connections are reused, and why a CDN helps with files.
- **Senior:** counts round trips, and explains why an edge also helps with answers that cannot be cached.
- **Staff:** measures at the user and not at the server, and says when a second region is worth its price.`,
    mistakes: `- Measuring only at the server. Its clock starts when the request arrives, after all of the waiting.
- Adding servers in the same region to help users who are far away.
- Sending changes, such as an order, as early data of a resumed connection (0-RTT). An attacker can record and repeat them.`,
  },
  {
    id: "network-live",
    level: "H2",
    title: "News for the client: poll, stream or WebSocket?",
    oneLiner: "Poll if a few seconds do not matter, stream if only the server talks, use a WebSocket if both do.",
    cardTopic: "H2.live",
    requirement: `**${count(WATCHERS)} customers** watch their delivery on a map at the same time. Each courier sends a new position about **every ${EVERY} seconds**, at irregular moments. The map should show it within about **1 second**. The customers themselves send nothing.

A round trip between phone and server takes **${formatLatency(TRIP)}**.`,
    predict: {
      question: `Each phone asks every 10 seconds, about as often as there is news. How many of the answers contain nothing new?`,
      options: [`About ${share(poll10.empty / poll10.requests)}`, "None", "About 10 %", "About 90 %"],
      explain: `News comes at irregular moments, so some intervals bring two and others none. At the same time, news waits ${formatLatency(poll10.delay)} on average. Asking more often makes the wait shorter and the empty answers more frequent.`,
    },
    options: [
      { name: "Polling", how: "The client asks at a fixed interval.", gain: "Plain requests. Any server can answer, nothing stays open, and it can be cached.", cost: "You pay for freshness with empty requests.", pickWhen: "A delay of many seconds is fine, or clients look only for a short time." },
      { name: "Long polling", how: `The server holds the request until there is news, up to ${HOLD} s. Then the client asks again.`, gain: `News arrives after ${formatLatency(long.delay)}, through any proxy that knows HTTP.`, cost: "A full request for each piece of news, and as many open connections as clients.", pickWhen: "News is rare and must be fast, or something on the way breaks streams." },
      { name: "Server-sent events", how: "One HTTP answer that never ends. The server writes each event into it.", gain: "Ordinary HTTP. The browser connects again by itself and says which event it saw last.", cost: "Text only, and only towards the client. Over HTTP/1.1, a browser allows about 6 connections per site.", pickWhen: "Only the server has something to say. It fits here." },
      { name: "WebSocket", how: "An HTTP request turns into a connection on which both sides send whenever they like.", gain: "Both directions, text or bytes, with a few bytes of overhead per message.", cost: "You build reconnecting, catching up and signs of life yourself. Balancers and proxies need long timeouts.", pickWhen: "The client sends often too: chat, games, editing together." },
    ],
    decidingFactor: `**Who has to talk, and how fast must it arrive?** If ten seconds of delay are fine, poll. If only the server has news, use server-sent events. Take a WebSocket when the client sends often as well.

An open connection is state. A server that holds ${count(PER_SERVER)} of them cannot be replaced without anybody noticing. That is the price of all the fast options, long polling included.`,
    figures: [
      {
        kind: "bars",
        title: `What ${count(WATCHERS)} watching customers cost`,
        unit: "per second",
        parts: ["Requests that bring news", "Requests that bring nothing", "Messages on open streams"],
        rows: LIVE.map(([label, c]) => {
          const pushed = c.requests === 0 ? news.rate : 0;
          return { label, values: [c.requests - c.empty, c.empty, pushed].map((v) => v * WATCHERS), text: `${count(two((c.requests + pushed) * WATCHERS))} per second`, note: `News arrives after ${formatLatency(c.delay)} on average` };
        }),
        caption: `One piece of news per customer every ${EVERY} s on average, at random. A request held open ends after ${HOLD} s at the latest. A message on an open stream is far cheaper than a request, which brings headers, a login check and a line in the log.`,
      },
      {
        kind: "curve",
        title: "The rarer the news, the more polling wastes",
        xLabel: "seconds between two pieces of news",
        yLabel: "per second",
        xLog: true,
        yLog: true,
        xTicks: [1, 10, 60, 600].map((v) => ({ at: v, label: String(v) })),
        yTicks: [[100, "100"], [1e3, "1k"], [1e4, "10k"], [1e5, "100k"], [1e6, "1M"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        series: LOADS,
        ...printCurve(LOADS, [1, 10, 60, 600], (g) => `${count(g)} s`, (v) => count(two(v))),
        caption: `${count(WATCHERS)} clients. Long polling needs a request per piece of news, and one every ${HOLD} s when nothing happens.`,
      },
      {
        kind: "matrix",
        title: "What does each way give you?",
        rowHeader: "Way",
        columns: ["Server sends at once", "Client sends on the same connection", "Browser reconnects and catches up"],
        rows: [
          { label: "Polling", cells: [no("at the next request"), no(), yes("each request is new")] },
          { label: "Long polling", cells: [yes(), no(), no("your code asks again")] },
          { label: "Server-sent events", cells: [yes(), no(), yes("sends the last event id")] },
          { label: "WebSocket", cells: [yes(), yes(), no("you build it")] },
        ],
        caption: "To catch up, the server must still have the missed events. For a map only the latest position counts, so you can simply send that.",
      },
    ],
    atTenX: `**${count(10 * WATCHERS)} open connections** need about ${(10 * WATCHERS) / PER_SERVER} servers, if one holds ${count(PER_SERVER)} (an assumption, so measure it). Two new problems appear.

- **Finding the right server.** The courier's position reaches one server, and the customer is connected to another. Every server subscribes to the deliveries that its customers watch, through a publish-subscribe layer such as Redis or Kafka.
- **Everybody at once.** When a server dies, ${count(PER_SERVER)} phones connect again. Within one second that is a wave of ${count(PER_SERVER)} handshakes. Spread at random over ${HOLD} seconds, it is about ${count(two(PER_SERVER / HOLD))} per second.`,
    interviewSignal: `Start with the need and not with the technology: "Customers only receive, and one second of delay is fine. So server-sent events are enough. For the chat with the courier I would use a WebSocket."

- **SDE II:** names polling, long polling, streams and WebSockets, and says when each fits.
- **Senior:** estimates requests and open connections, and explains how news finds the server that holds the user.
- **Staff:** plans releases and failures with open connections, and drops outdated positions instead of queueing them for slow clients.`,
    mistakes: `- "Real time, so WebSocket." If only the server talks, server-sent events do the same with less to build.
- Letting all clients reconnect at once, without a random wait.
- Taking a connection that looks open for one that works. Phones change networks silently, so send a sign of life every now and then.`,
  },
  {
    id: "network-cdn",
    level: "H2",
    title: "CDN: what may it keep, and under which key?",
    oneLiner: "The key holds exactly what changes the answer; versioned names live long, everything else briefly.",
    cardTopic: "H2.cdn",
    requirement: `A shop has **${count(PRODUCTS)} product pages** and gets **${count(VIEWS)} page views per second**, spread over **${REGIONS} regions** of the world. A page is the same for everybody. A new price may take up to **1 minute** to show.

The marketing team sends out links such as \`/p/17?campaign=spring\`. There are about **${LINKS} campaigns**. The servers can build **300 pages per second**.`,
    predict: {
      question: `The CDN keeps each page for 1 minute and uses the whole address as the key, including the campaign. How many of the ${count(VIEWS)} views per second still reach the servers?`,
      options: [LINKS, 1].map((v) => `About ${count(two(cdn(MINUTE, false, v).originRate))}`).concat("About 30", "All of them"),
      explain: `For the CDN, each page now exists ${LINKS} times. Most of these copies run out before anyone asks for them again. With the campaign left out of the key, about ${count(two(cdn(MINUTE, false).originRate))} views per second get through.`,
    },
    options: [
      { name: "Fetch on demand (pull)", how: "The edge asks the origin when it lacks something, and keeps the answer for a set time.", gain: "Nothing to upload, and only what is asked for takes up space.", cost: "The first visitor in each region waits. Old content shows until the time is up.", pickWhen: "There are many pages and most are rarely seen. It fits here." },
      { name: "Upload in advance (push)", how: "You copy the files to the CDN before anyone asks.", gain: "Not even the first visitor waits, and the origin can be off.", cost: "You must upload, replace and delete everything yourself.", pickWhen: "A few large files that change rarely: a game update, a film on the day it starts." },
      { name: "Purge on change", how: "Keep pages for long, and tell the CDN which page to drop when the price changes.", gain: "High hit ratio, and changes show within seconds.", cost: "Each change must trigger a purge. One that gets lost leaves the old price up, so keep a time limit as well.", pickWhen: "Changes are rare and must show quickly." },
      { name: "New name for each version", how: "The file is called app.3f9a.js. A change makes a new name.", gain: "Can be kept for a year, and old and new never mix.", cost: "Works only if something else, such as the page, names the current version.", pickWhen: "Scripts, styles and images. Do this for all of them." },
    ],
    decidingFactor: `**What changes the answer?** All of that belongs in the key, and nothing else. Too little in the key shows one user the page of another. Too much, and the cache stays cold.

Then ask **how old an answer may be**. That gives you the time limit. Here it is 1 minute, so pages can be cached without any purge.

The right key can still be too much for the servers. With ${LANGUAGES} languages, ${count(two(cdn(MINUTE, false, LANGUAGES).originRate))} views per second get through, and only 300 can be served. A **shield**, one more cache in front of the servers, brings that down to about ${count(two(cdn(MINUTE, true, LANGUAGES).originRate))}.`,
    figures: [
      {
        kind: "bars",
        title: "One careless key, and the servers are overloaded",
        unit: "views per second",
        parts: ["Reach the servers", "Answered by the CDN"],
        rows: KEYS.map(([label, v]) => {
          const r = cdn(MINUTE, false, v);
          return { label, values: [r.originRate, VIEWS - r.originRate], text: `${count(two(r.originRate))} per second reach the servers`, note: v === 1 ? "One copy of each page and region" : `${v} copies of each page and region` };
        }),
        caption: `Pages are kept for 1 minute in each of ${REGIONS} regions. Popularity follows a Zipf law with exponent ${SKEW}, and views come at random. Languages and campaigns are equally common. Language does change the page, so it has to be in the key. The campaign does not.`,
      },
      {
        kind: "curve",
        title: "What reaches the servers, by time limit",
        xLabel: "seconds that a page is kept",
        yLabel: "views per second",
        xLog: true,
        yLog: false,
        xTicks: [[1, "1 s"], [10, "10 s"], [60, "1 min"], [600, "10 min"], [3600, "1 h"]].map(([v, label]) => ({ at: v as number, label: label as string })),
        yTicks: [0, 500, 1000, 1500, 2000].map((v) => ({ at: v, label: count(v) })),
        series: ORIGIN,
        ...printCurve(ORIGIN, [1, 10, 60, 600], (t) => `${t} s`, (v) => count(two(v))),
        caption: "The key is the path only. A shield is one more cache between the edges and the origin, so that the regions do not each fetch the same page. Copies at the edges run out together with the one in the shield.",
      },
      {
        kind: "matrix",
        title: "May the CDN keep it?",
        rowHeader: "Answer",
        columns: ["Shared copy", "Key and time limit"],
        rows: [
          { label: "Script or image with a version in its name", cells: [yes(), yes("path; a year")] },
          { label: "Product page", cells: [yes(), yes("path and language; 1 minute")] },
          { label: "Number of items left", cells: [yes("briefly"), yes("path; a few seconds, checked again at checkout")] },
          { label: "Shopping cart, account", cells: [no("private"), no("mark it private or no-store")] },
          { label: "Answer to a POST", cells: [no(), no("goes to the servers")] },
        ],
        caption: "A judgement for this shop, and not computed. A page that greets the user by name can still be shared, if the greeting is loaded separately.",
      },
    ],
    atTenX: `At **${count(10 * VIEWS)} views per second**, the hit ratio rises by itself, because every copy is used more often before it runs out. The servers do not get ten times the load.

The dangerous moments are others. After a purge of everything, all views go to the servers at once. When a very popular page runs out, many requests ask for it together. Let the CDN merge equal requests into one, and let it serve the old copy while it fetches the new one (\`stale-while-revalidate\`).`,
    interviewSignal: `Name key and lifetime for each kind of answer: "Product pages are public. The key is path and language, and they live for one minute. Scripts have a hash in the name and live for a year. The cart never goes into a shared cache."

- **SDE II:** puts static files on a CDN and gives them versioned names.
- **Senior:** chooses keys and lifetimes, and estimates what still reaches the origin.
- **Staff:** asks what happens to the origin when the cache is empty, and whether it could survive that.`,
    mistakes: `- Leaving the default key. In many CDNs it contains the whole query string.
- Caching an answer that sets a cookie. The next visitor may get the session of the first.
- Purging the CDN and forgetting the browsers. Their copies stay until their time is up.`,
  },
  {
    id: "network-http",
    level: "H2",
    title: "HTTP/1.1, 2 or 3: who waits for whom?",
    oneLiner: "HTTP/2 stops requests from queueing; HTTP/3 also stops one lost packet from holding up the others.",
    cardTopic: "H2.http",
    requirement: `The start screen of an app loads **${PIECES} small pieces** (pictures and data) of about ${PACKETS} packets each. The users are on mobile networks with a round trip of **${formatLatency(MOBILE)}** and about **${pct(LOSS)} lost packets**.

Each piece is shown as soon as it has arrived.`,
    predict: {
      question: `HTTP/2 sends all ${PIECES} answers interleaved over one TCP connection, and ${pct(LOSS)} of the packets get lost. How many of the answers are held up?`,
      options: [`About ${share(two(at("one-order", LOSS)))}`, `About ${share(at("own-order", LOSS))}`, "About 1 %", "None"],
      explain: `TCP hands over all bytes in order. Behind a gap everything waits, even the packets of other answers that have long arrived. Only about ${share(at("own-order", LOSS))} of the answers have lost a packet of their own.`,
    },
    options: [
      { name: "HTTP/1.1", how: `One request at a time per connection. Browsers open about ${BROWSER_CONNECTIONS} connections per site.`, gain: "Simple, easy to read in a log, and works everywhere.", cost: `Many small requests queue up: ${serialRounds(PIECES, BROWSER_CONNECTIONS)} rounds here instead of 1.`, pickWhen: "A few requests at a time, or a simple service behind a balancer." },
      { name: "HTTP/2", how: "Many requests at once over one TCP connection, with compressed headers.", gain: "No queue for small requests, and one handshake instead of six.", cost: "A lost packet stops all of them for a moment.", pickWhen: "The network is good: inside a data centre, gRPC, users on a cable." },
      { name: "HTTP/3", how: "Like HTTP/2, but over QUIC, which runs on UDP and knows the single streams.", gain: "A loss holds up only its own answer. One round trip less at the start, and a connection survives a change from Wi-Fi to mobile.", cost: "Needs more CPU per byte in many setups. Some networks block UDP, so clients fall back to HTTP/2.", pickWhen: "Users are on mobile networks and the edge offers it. It fits here." },
      { name: "Fewer requests", how: "One endpoint returns the data for the whole screen.", gain: "Helps with every protocol, and the server can fetch the parts in parallel.", cost: "The parts can no longer be cached separately, and the slowest one delays all.", pickWhen: "The pieces belong together and are always needed together." },
    ],
    decidingFactor: `**How good is the network between the two sides?** Without loss, HTTP/2 and HTTP/3 are alike once connected. With ${pct(LOSS)} loss, HTTP/3 lets most pieces through.

And **does the screen wait for the last piece?** If it does, HTTP/3 helps far less. With ${pct(LOSS)} loss, some packet of the page is lost in ${share(anyLoss(page(LOSS)))} of the cases, with either protocol.`,
    figures: [
      {
        kind: "bars",
        title: `Waiting for ${PIECES} answers, without loss`,
        unit: "seconds",
        parts: ["Round trips"],
        rows: ([["HTTP/1.1, 1 connection", 1], [`HTTP/1.1, ${BROWSER_CONNECTIONS} connections`, BROWSER_CONNECTIONS], ["HTTP/2 or HTTP/3", PIECES]] as const).map(([label, c]) => {
          const rounds = serialRounds(PIECES, c);
          return { label, values: [rounds * MOBILE], text: formatLatency(rounds * MOBILE), note: `${rounds} round trip${rounds === 1 ? "" : "s"}` };
        }),
        caption: `A round trip takes ${formatLatency(MOBILE)}. The connections are open and may already send enough packets at once, and the servers answer immediately.`,
      },
      {
        kind: "curve",
        title: "Answers held up by a lost packet",
        xLabel: "lost packets, %",
        yLabel: "answers held up",
        xLog: false,
        yLog: false,
        xTicks: [0, 1, 2, 3, 4, 5].map((v) => ({ at: v, label: String(v) })),
        yTicks: [0, 0.25, 0.5, 0.75, 1].map((v) => ({ at: v, label: pct(v) })),
        series: WAITING,
        ...printCurve(WAITING, [0.1, 1, 2, 5], (v) => `${Number(v.toFixed(1))} %`, share),
        caption: `${PIECES} answers of ${PACKETS} packets that take turns on the line. Each packet is lost independently; in reality losses come in bursts, which is milder for HTTP/2. "Held up" means later than without loss, usually by about one round trip. HTTP/1.1 has fewer victims but starts with the longer queue above.`,
      },
    ],
    atTenX: `With **${10 * PIECES} pieces**, HTTP/1.1 needs ${serialRounds(10 * PIECES, BROWSER_CONNECTIONS)} rounds. HTTP/2 does better, but servers usually allow about 100 requests at once on a connection, so it takes ${serialRounds(10 * PIECES, 100)} rounds. At this point the protocol is no longer the problem. Load what is visible first, and join small requests.

Between services, remember the other side of one connection: a layer 4 balancer sends everything on it to a single server.`,
    interviewSignal: `Say which waiting you remove: "HTTP/2 removes the queue in the browser. HTTP/3 also removes the waiting behind a lost packet. Our users are on mobile networks, so I would switch it on at the edge and keep HTTP/2 inside."

- **SDE II:** knows that HTTP/2 sends many requests over one connection.
- **Senior:** explains where HTTP/2 still waits, and why HTTP/3 runs over UDP.
- **Staff:** asks for loss rates and measurements from real users before changing anything, and first cuts the number of requests.`,
    mistakes: `- "UDP loses data, so HTTP/3 is unreliable." QUIC repeats lost packets itself, for each stream.
- Keeping the old tricks for HTTP/1.1, such as spreading files over several host names. With HTTP/2 they cost extra handshakes.
- Expecting HTTP/3 to speed up calls inside a data centre, where hardly any packet is lost.`,
  },
];
