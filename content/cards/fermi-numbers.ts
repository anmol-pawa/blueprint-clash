import type { McqCard } from "@/lib/battle/cards";
import { SECONDS_PER_YEAR, availabilityParallel, availabilitySeries, downtimePerYearSeconds, missTraffic, qpsFromDaily } from "@/lib/estimation";
import { LATENCY, LATENCY_CHECKED, NEW_YORK_LONDON_KM, LIGHT_KM_PER_S, anySlow, diskRandomReadSeconds, fibreRoundTripSeconds, formatLatency, transferSeconds } from "@/lib/estimation/latency";
import { littlesLaw } from "@/lib/sim/queueing";
import { num, pct, rate, size, time } from "../forge/shared";

/**
 * Numbers cards (GDD §5.7, CURRICULUM H1): powers of two, everyday conversions, latency and nines. The right option and
 * the numeric distractors are computed, never typed; each distractor is a slip people really make. The right option is
 * listed first here and shuffled on screen.
 */
type Topic = "powers" | "method" | "latency" | "nines";
const card = (topic: Topic, id: string, level: 1 | 2 | 3, prompt: string, right: string, wrong: [string, string, string], explain: string): McqCard => ({
  id: `fn-${topic}-${id}`,
  kind: "mcq",
  topic: `H1.${topic}`,
  level,
  prompt,
  options: [right, ...wrong],
  answer: [0],
  explain,
});

const APPROX = `Approximate figures, checked ${LATENCY_CHECKED}.`;
const ms = formatLatency;
const year = downtimePerYearSeconds;
const month = (a: number) => year(a) / 12;
const surplus = (k: number) => pct(Number((1.024 ** k - 1).toFixed(3)));

const HDD = diskRandomReadSeconds(8e-3, 7200);
const OCEAN = fibreRoundTripSeconds(NEW_YORK_LONDON_KM);
const chain = availabilitySeries(Array.from({ length: 5 }, () => 0.999));
const LADDER = [LATENCY.memory, LATENCY.ssd, LATENCY.crossZone, { label: "Round trip from New York to London", seconds: OCEAN }];
const ladder = (...order: number[]) => order.map((i) => ["Memory read", "NVMe read", "Trip to another zone", "Trip across the Atlantic"][i]).join(", ");
const byLatency = LADDER.map((x, i) => ({ i, s: x.seconds })).sort((a, b) => a.s - b.s).map((x) => x.i);

export const FERMI_NUMBERS_DECK: McqCard[] = [
  // ---- Powers of two ----------------------------------------------------
  card("powers", "30", 1, "Roughly how much is 2^30?", num(2 ** 30), [num(2 ** 20), num(2 ** 40), num(2 ** 32)],
    "Every ten powers of two is about a factor of a thousand: 2^10 a thousand, 2^20 a million, 2^30 a billion, 2^40 a trillion."),
  card("powers", "u32", 1, "How many different values fit in 32 bits?", num(2 ** 32), [num(2 ** 31), num(2 ** 30), num(2 ** 40)],
    `2^32 = 2^30 x 4, so about ${num(2 ** 32)}. A signed integer keeps only ${num(2 ** 31)} of them for non-negative numbers, which is the usual ceiling of an auto-increment key.`),
  card("powers", "id-runway", 2, "A table uses a signed 32-bit auto-increment key and takes 1,000 inserts per second. When does it run out?",
    `After ${time(2 ** 31 / 1000)}`, [`After ${time(2 ** 31 / 1e4)}`, `After ${time(2 ** 31 / 100)}`, `After ${num(2 ** 31 / SECONDS_PER_YEAR)} years`],
    `2^31 / 1,000 is about 2 million seconds: ${time(2 ** 31 / 1000)}. At one insert per second it would last decades, which is why nobody notices early. Use 64-bit keys from the start.`),
  card("powers", "base62", 2, "A short link code has 7 characters from a-z, A-Z and 0-9. How many codes exist?",
    num(62 ** 7), [num(62 ** 6), num(36 ** 7), num(62 * 7)],
    `62 choices per character, multiplied: 62^7 = ${num(62 ** 7)}. Six characters give ${num(62 ** 6)}, and lower case with digits only gives ${num(36 ** 7)} for seven.`),
  card("powers", "bits-for-million", 2, "How many bits do you need to give a million items different numbers?",
    `${Math.ceil(Math.log2(1e6))} bits`, [`${Math.ceil(Math.log2(1e3))} bits`, `${Math.ceil(Math.log2(1e9))} bits`, "1,000 bits"],
    "2^20 is just over a million. Going the other way is the same trick: count the thousands, ten bits for each."),
  card("powers", "tib", 3, "How much larger is a tebibyte (2^40 bytes) than a terabyte (10^12 bytes)?",
    `About ${surplus(4)}`, [`About ${surplus(1)}`, `About ${surplus(3)}`, "They are the same size"],
    "The gap of 2.4 % at a kilobyte compounds with every step. It is well inside the error of an estimate, so use powers of ten and say so. It matters when you read a real disk's capacity."),

  // ---- Conversions and method -------------------------------------------
  card("method", "million-a-day", 1, "One million requests per day is about how many per second?",
    rate(qpsFromDaily(1e6)), [rate(qpsFromDaily(1e7)), rate(qpsFromDaily(1e6) * 60), rate(qpsFromDaily(1e8))],
    `A day has 86,400 seconds, close to 10^5. So a million a day is about ${rate(qpsFromDaily(1e6))}. Learn this one and scale it: 100 million a day is ${rate(qpsFromDaily(1e8))}.`),
  card("method", "billion-kb", 1, "How much space do one billion records of 1 KB take, before copies?",
    size(1e9 * 1e3), [size(1e9 * 1e2), size(1e6 * 1e3), size(1e12 * 1e3)],
    "Add the exponents: 10^9 x 10^3 = 10^12 bytes, one terabyte. That fits on one drive, so with small records it is often the request rate or the need for copies that forces more machines."),
  card("method", "gigabit", 1, "How many bytes per second does a 1 Gbit/s link carry at most?",
    `${size(1e9 / 8)}/s`, [`${size(1e9)}/s`, `${size(1e9 * 8)}/s`, `${size(1e9 / 80)}/s`],
    "Links are sold in bits, data is measured in bytes: divide by 8. Protocol overhead takes a little more."),
  card("method", "copy-10tb", 2, "You copy 10 TB over a dedicated 10 Gbit/s link. At best, how long does it take?",
    time(transferSeconds(10e12, 10e9)), [time(transferSeconds(10e12, 10e9) / 8), time(transferSeconds(10e12, 1e9)), time(transferSeconds(10e12, 100e9))],
    `80 Tbit over 10 Gbit/s is 8,000 seconds, about ${time(transferSeconds(10e12, 10e9))}. This is the number behind "just rebuild the replica": until it finishes you are one copy short.`),
  card("method", "little", 2, "A service handles 2,000 requests per second and each takes 50 ms. How many are in progress on average?",
    num(littlesLaw(2000, 0.05)), [num(2000 / 50), num(littlesLaw(2000, 0.5)), num(2000 * 50)],
    "Little's law: in progress = arrival rate x time in the system. It sizes thread pools and connection pools. If latency doubles, so does the number in progress, and the pool may run dry."),
  card("method", "miss-doubles", 3, "A cache hit ratio slips from 99 % to 98 %. What happens to the load on the database behind it?",
    `It grows to ${Math.round(missTraffic(1, 0.98) / missTraffic(1, 0.99))}x`, ["It grows by 1 %", "It falls by 1 %", "It grows to 10x"],
    "The database sees only the misses, and those went from 1 % to 2 % of the traffic. Near the top, think in miss ratio: every point lost is a large multiple for whatever stands behind the cache."),
  card("method", "tail-fanout", 3, "A page needs answers from 100 servers. Each is slow 1 % of the time, independently. How often is the page slow?",
    `About ${pct(Number(anySlow(100, 0.01).toFixed(2)))} of the time`, ["About 1 % of the time", `About ${pct(Number(anySlow(10, 0.01).toFixed(2)))} of the time`, "Always"],
    "All 100 must be fast: 0.99^100 is about 0.37. A rare delay on one server becomes the normal case for the page. Fewer calls, hedged requests or partial answers fix it; a better average does not."),

  // ---- Latency ----------------------------------------------------------
  card("latency", "ladder", 1, "Which list runs from fastest to slowest?",
    ladder(...byLatency), [ladder(1, 0, 2, 3), ladder(0, 2, 1, 3), ladder(2, 0, 1, 3)],
    `About ${ms(LATENCY.memory.seconds)}, ${ms(LATENCY.ssd.seconds)}, ${ms(LATENCY.crossZone.seconds)} and at least ${ms(OCEAN)}. ${APPROX} The order is what steers a design, and it changes far more slowly than the numbers.`),
  card("latency", "ram-vs-ssd", 1, "Roughly how much slower is a random read from an NVMe drive than from main memory?",
    `${num(LATENCY.ssd.seconds / LATENCY.memory.seconds)}x`.replace("1 K", "1,000"), ["10x", "2x", "1,000,000x"],
    `About ${ms(LATENCY.ssd.seconds)} against ${ms(LATENCY.memory.seconds)}. ${APPROX} That gap is why databases keep hot pages in memory.`),
  card("latency", "remote-cache", 2, "A value sits in a cache on another machine in the same zone. What dominates the time to read it?",
    "The network round trip", ["The memory read on the cache server", "Finding the key in the hash table", "The cache server's disk"],
    `The trip is about ${ms(LATENCY.zone.seconds)}; the memory read is about ${ms(LATENCY.memory.seconds)}, thousands of times less. ${APPROX} So batch keys into one request, and keep the very hottest ones in the process itself.`),
  card("latency", "n-plus-one", 2, `A page runs 100 small queries one after another. Each costs a ${ms(LATENCY.zone.seconds)} round trip. How long is spent on the network alone?`,
    ms(100 * LATENCY.zone.seconds), [ms(LATENCY.zone.seconds), ms(10 * LATENCY.zone.seconds), ms(1000 * LATENCY.zone.seconds)],
    "Trips in sequence add up. One query with a join or an IN list pays for the trip once. This is the N+1 problem, and it is invisible on a laptop where the database is local."),
  card("latency", "hdd", 2, "A 7,200 rpm disk needs 8 ms for an average seek. How many random reads per second can it do, one at a time?",
    `About ${Math.round(1 / HDD)}`, [`About ${Math.round(10 / HDD)}`, `About ${num(1000 / HDD)}`, `About ${Math.round(0.1 / HDD)}`],
    `One turn takes 8.3 ms, so the average wait is half of that. Seek plus wait is ${ms(HDD)} per read. Reading in sequence avoids both, which is why logs and LSM trees write in order.`),
  card("latency", "atlantic-floor", 2, "New York to London is about 5,570 km. What is the least a round trip over fibre can take?",
    `About ${ms(OCEAN)}`, [`About ${ms(OCEAN / 2)}`, `About ${ms((2 * NEW_YORK_LONDON_KM) / LIGHT_KM_PER_S)}`, `About ${ms(OCEAN / 10)}`],
    "Light in glass covers about 200,000 km per second, and it has to go there and back. Real routes take longer. No hardware removes this: only moving the data closer or making fewer trips does."),
  card("latency", "handshakes", 3, "A client 80 ms (round trip) away opens a new HTTPS connection with TCP and TLS 1.3 and sends one request. How long until the first byte, ignoring server time?",
    ms(3 * 0.08), [ms(0.08), ms(2 * 0.08), ms(4 * 0.08)],
    "One round trip for TCP, one for TLS 1.3, one for the request (no session resumption). TLS 1.2 needs one more. Reusing connections, or ending them at a nearby edge, saves more than any tuning of the server."),
  card("latency", "hot-row", 3, `Every commit waits for a copy in another zone, a ${ms(LATENCY.crossZone.seconds)} round trip. One row is updated by transactions that must hold its lock until the commit. What limits that row?`,
    `At most about ${num(1 / LATENCY.crossZone.seconds).replace("1 K", "1,000")} updates per second`,
    ["The number of cores on the primary", "Nothing: commits run in parallel", `At most about ${num(1 / LATENCY.memory.seconds)} updates per second`],
    "Updates of the same row queue behind the lock, so they run one round trip at a time. Other rows are not affected. Split the counter into several rows, or combine many updates into one commit."),

  // ---- Nines --------------------------------------------------------------
  card("nines", "three-year", 1, "How much downtime does 99.9 % allow per year?",
    time(year(0.999)), [time(year(0.99)), time(year(0.9999)), time(month(0.999))],
    `A year is 8,760 hours; a thousandth of it is ${time(year(0.999))}. Each extra nine divides by ten.`),
  card("nines", "four-year", 1, "How much downtime does 99.99 % allow per year?",
    time(year(0.9999)), [time(year(0.999)), time(year(0.99999)), time(month(0.9999))],
    `About ${time(year(0.9999))}. One incident handled by a person who has to wake up and log in can use most of it, so four nines means automatic failover.`),
  card("nines", "three-month", 2, "Your target is 99.9 % measured per month. How long may you be down in a month?",
    time(month(0.999)), [time(year(0.999)), time(month(0.9999)), time(month(0.99))],
    `${time(year(0.999))} a year, divided by 12. Always ask about the window: the same nines over a month do not let you save a quiet January for a bad March.`),
  card("nines", "chain", 2, "A request needs five services, each up 99.9 % of the time and failing independently. How available is the request?",
    `About ${pct(Number(chain.toFixed(3)))}`, ["About 99.9 %", "About 99.99 %", `About ${pct(Number(availabilitySeries(Array.from({ length: 50 }, () => 0.999)).toFixed(2)))}`],
    "Availabilities multiply along a chain; for small numbers, simply add the downtimes. Five times 0.1 % is 0.5 %. The cure is fewer required calls, not only better services."),
  card("nines", "pair", 2, "Two replicas are each up 99 % of the time and fail independently. One is enough. How available is the pair?",
    pct(Number(availabilityParallel([0.99, 0.99]).toFixed(6))), [pct(0.99), pct(0.98), pct(0.995)],
    "Both must be down at once: 1 % of 1 %. The word to distrust is independently. A bad release or a shared switch takes out both, so real pairs do worse than this."),
  card("nines", "requests", 2, "A service gets 10 million requests per day and promises that 99.95 % succeed. How many may fail per day?",
    num(missTraffic(10e6, 0.9995)), [num(missTraffic(10e6, 0.995)), num(missTraffic(10e6, 0.99995)), num(missTraffic(10e6, 0.95))],
    "0.05 % of 10 million. Counting failed requests instead of minutes also catches partial outages, where the service is up for most people and broken for some."),
  card("nines", "slow-rollback", 3, "Bad releases take 30 minutes to detect and roll back, and hit all users. The target is 99.95 % per year. How many can you afford?",
    `${Math.floor(year(0.9995) / 1800)} per year, with nothing else going wrong`, [`${Math.floor(year(0.9995) / 1800 / 12) + 1} per month, with nothing else going wrong`, `${Math.floor(year(0.995) / 1800)} per year, with nothing else going wrong`, "None at all"],
    `The budget is ${time(year(0.9995))} a year, half an hour at a time. If you count failed requests, a canary that exposes 5 % of users for the same half hour spends a twentieth as much. Smaller blast radius buys more than fewer releases.`),
];
