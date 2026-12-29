import { printCurve, type SystemLesson } from "@/lib/lessons/system";
import { coveringSeconds, entriesRead, indexBreakEven, indexSeconds, scanSeconds, tablePages, type OrdersIndex, type OrdersQuery } from "@/lib/sim/accessPath";
import { copyBreakEven, opsPerView, pageOps, type DataModel } from "@/lib/sim/dataModel";
import { exploreIsolation, type IsolationLevel, type IsolationStory, type TxEvent, type WriteStyle } from "@/lib/sim/isolation";
import { bloomFalsePositive, btreeRandomWrites, loadLsm, type Compaction } from "@/lib/sim/storageEngine";

/**
 * Data Vaults lessons (CURRICULUM H5). Original wording. Every figure and every number in the text that a model can
 * produce comes from a solver; `tests/data-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const short = (v: number) => (v >= 1e6 ? `${Number((v / 1e6).toPrecision(2))} M` : v >= 1e4 ? `${Math.round(v / 1e3)} K` : count(v));
const secs = (s: number) => (s < 1 ? `${Number((s * 1000).toPrecision(2))} ms` : `${Number(s.toPrecision(2))} s`);

// ---- Isolation ---------------------------------------------------------------------------------------------
const SALES = 40;
const txRun = (label: string, story: IsolationStory, level: IsolationLevel, names: Record<string, string>, verdict: string) => {
  const events = exploreIsolation(story, level).witness!;
  const start: Record<string, number> = story === "last-seat" ? { seats: 1 } : { ada: 1, bo: 1 };
  const stores = (e: Pick<TxEvent, "rows" | "done">, end: boolean) => [
    ...Object.entries(e.rows).map(([k, v]) => ({ name: names[k], value: String(v) })),
    { name: names.done, value: e.done.length === 0 ? "none" : e.done.join(", "), ...(end ? { bad: true } : {}) },
  ];
  return { label, start: stores({ rows: start, done: [] }, false), events: events.map((e, i) => ({ actor: e.actor, text: e.text, stores: stores(e, i === events.length - 1) })), verdict };
};
const APPROACHES: [string, IsolationLevel, WriteStyle][] = [
  ["Read committed", "read-committed", "read-write"],
  ["Read committed, and the read locks the rows", "read-committed", "lock-first"],
  ["Snapshot (repeatable read)", "snapshot", "read-write"],
  ["Serializable", "serializable", "read-write"],
];
const isolationCell = (story: IsolationStory, level: IsolationLevel, style: WriteStyle) => {
  const r = exploreIsolation(story, level, style);
  return r.brokenRuns > 0 ? { ok: false, text: "can happen" } : { ok: true, text: r.errorRuns > 0 ? "never, but may end in an error" : "never" };
};

// ---- Indexes -----------------------------------------------------------------------------------------------
const ORDERS = { rows: 100_000_000, rowBytes: 200, pageBytes: 8_192, fanout: 400 };
const DISK = { randomRead: 0.0001, scanRate: 1e9 };
const USUAL = 50, BIG = 200_000, LATEST = 20, DAYS = 730;
const even = indexBreakEven(ORDERS, DISK);
const MATCHES = [...new Set([USUAL, BIG, ...Array.from({ length: 43 }, (_, i) => Math.round(10 ** (i / 6)))])].sort((a, b) => a - b);
const LOOKUPS = [
  { label: "Read the whole table", points: MATCHES.map((k): [number, number] => [k, scanSeconds(ORDERS, DISK)]) },
  { label: "Index on customer", points: MATCHES.map((k): [number, number] => [k, indexSeconds(ORDERS, DISK, k)]) },
  { label: "Index holds all columns needed", points: MATCHES.map((k): [number, number] => [k, coveringSeconds(ORDERS, DISK, k)]) },
  { label: `Index on customer and time, newest ${LATEST}`, points: MATCHES.map((k): [number, number] => [k, indexSeconds(ORDERS, DISK, Math.min(LATEST, k))]) },
];
const newest = indexSeconds(ORDERS, DISK, LATEST);
const QUERIES: OrdersQuery[] = ["latest", "customer-recent", "all-recent"];
const ORDER_SHAPE = { rows: ORDERS.rows, perCustomer: USUAL, recent: 1 / DAYS };
const INDEXES: [string, OrdersIndex][] = [["customer", "customer"], ["time", "created"], ["customer, time", "customer-created"], ["time, customer", "created-customer"]];
const readCell = (index: OrdersIndex, query: OrdersQuery) => {
  const n = entriesRead(index, query, ORDER_SHAPE, LATEST);
  // The day of one customer needs the day's entries from a time index: far more than it returns.
  const wasted = query === "customer-recent" && n > 1_000;
  return { ok: n < 1e6 && !wasted, text: n < 1 ? "1" : short(n) };
};

// ---- Storage engines ---------------------------------------------------------------------------------------
const RECEIPTS = 50_000, RECEIPT = 100, TOTAL = 1e12, PAGE = 8_192, BUFFER = 64e6, RATIO = 10, CHECKPOINT = 300, BITS = 10;
const incoming = (RECEIPTS * RECEIPT) / 1e6; // MB per second
const batches = TOTAL / BUFFER;
const lsm = (how: Compaction, ratio = RATIO) => loadLsm(batches, ratio, how);
const levelled = lsm("levelled"), tiered = lsm("tiered");
const randomPages = btreeRandomWrites({ pages: TOTAL / PAGE, pageBytes: PAGE, rowBytes: RECEIPT, rowsPerCheckpoint: RECEIPTS * CHECKPOINT });
const inOrder = PAGE / (Math.floor(PAGE / RECEIPT) * RECEIPT);
const diskBar = (label: string, factor: number, note: string) => ({ label, values: [incoming, factor * incoming], text: `${count((1 + factor) * incoming)} MB/s`, note });
const RATIOS = Array.from({ length: 19 }, (_, i) => i + 2);
const TUNING = (["levelled", "tiered"] as const).flatMap((how) => {
  const at = RATIOS.map((r) => [r, lsm(how, r)] as const), name = how === "levelled" ? "Levelled" : "Tiered";
  return [
    { label: `${name}: times written`, points: at.map(([r, s]): [number, number] => [r, s.writes]) },
    { label: `${name}: runs to look through`, points: at.map(([r, s]): [number, number] => [r, s.meanRuns]) },
  ];
});
const maybe = bloomFalsePositive(BITS);

// ---- Modelling ---------------------------------------------------------------------------------------------
const VIEWS = 5_000, RENAMES = 2, COMMENTS = 20, COPIES = 200, FAMOUS = 50_000, PRESENCE = 2_500;
const SHAPE = { comments: COMMENTS, copiesPerUser: COPIES };
const MODELS: [DataModel, string][] = [["separate", "Three tables"], ["comments-inside", "Comments inside, names looked up"], ["all-inside", "Comments and names inside"]];
const PER_CHANGE = Array.from({ length: 25 }, (_, i) => 10 ** (i / 6));
const MODEL_LINES = MODELS.map(([m, label]) => ({ label, points: PER_CHANGE.map((v): [number, number] => [v, opsPerView(m, SHAPE, v)]) }));
const pays = copyBreakEven("all-inside", "comments-inside", SHAPE);
const perSecond = (m: DataModel, changes = RENAMES) => VIEWS * opsPerView(m, SHAPE, VIEWS / changes);
const good = (text = "yes") => ({ ok: true, text }), weak = (text: string) => ({ ok: false, text });

export const DATA_VAULTS_LESSONS: SystemLesson[] = [
  {
    id: "data-isolation",
    level: "H5",
    title: "Two buyers, one seat: what a transaction protects",
    oneLiner: "A transaction alone does not stop a double sale. I check and change in one statement, or lock what I read.",
    cardTopic: "H5.txn",
    requirement: `A theatre sells seats. The code opens a transaction, reads how many seats are left, and if there is at least 1, writes the number minus 1 and commits. At the start of a sale **${SALES} buyers** press the button within the same second.

No seat may be sold twice. The same database also keeps the duty list of the box office, with a rule: **at least 1 person is on duty**. Two people may ask to leave at the same moment.`,
    predict: {
      question: "One seat is left. Two buyers run the transaction at the same time, on the default level of many databases (read committed). Can both get the seat?",
      options: ["Yes: both can read 1 before either commits", "No: the transaction makes the second one wait", "No: the second commit fails with an error", "Yes, but only if the database crashes in between"],
      explain: "Reading takes no lock that would stop the other one. Both read 1, and both decide that they may buy. The second write waits for the first commit, and then puts 0 over 0. Nobody gets an error. This is called a lost update.",
    },
    options: [
      { name: "One statement", how: "UPDATE ... SET seats = seats - 1 WHERE seats > 0, then look at how many rows were changed.", gain: "Correct on every level, short, and nobody has to try again on read committed.", cost: "Works only if the rule looks at nothing but the row that is changed.", pickWhen: "Counters, stock, balances. It fits the seats." },
      { name: "Lock what you read", how: "SELECT ... FOR UPDATE on every row that the decision depends on, always in the same order.", gain: "The decision can be as complicated as you like.", cost: "Others wait as long as your transaction takes. Rows that do not exist yet cannot be locked like this.", pickWhen: "The rule spans a few known rows, and conflicts are common. It fits the duty list." },
      { name: "Compare a version", how: "Read a version number along with the row. Write only if it is still the same, otherwise start again.", gain: "No lock while a person thinks. Works across several requests.", cost: "The loser has to try again, and with many conflicts most of them lose.", pickWhen: "Conflicts are rare, such as two people who edit one document." },
      { name: "Serializable", how: "The database guarantees a result as if the transactions had run one after the other.", gain: "Every rule is safe, even those that nobody thought about.", cost: "Transactions may end with an error, so every one of them needs a retry. Some throughput is lost.", pickWhen: "Rules span many rows, and correctness matters more than speed." },
    ],
    decidingFactor: `**Does the rule look only at the row you change?** Then one statement is enough. If it looks at other rows as well, as "at least 1 on duty" does, then lock all rows that you looked at, or use serializable.

The snapshot level is a trap here. It catches the seat, because both write the **same** row. It does not catch the duty list, because each person changes only their **own** row. This second fault is called write skew.`,
    figures: [
      {
        kind: "race",
        title: "Step through two broken rules",
        runs: [
          txRun("The last seat", "last-seat", "read-committed", { seats: "Seats left", done: "Has a ticket" }, "Two tickets for one seat. The number of seats looks fine, so nobody notices before the evening of the show."),
          txRun("The duty list", "on-call", "snapshot", { ada: "Ada on duty", bo: "Bo on duty", done: "Went home" }, "Each of them saw two people on duty and changed a different row. The database sees no conflict, and nobody is left."),
        ],
        caption: "Each is a shortest run that breaks the rule, found by trying every order of the steps. The numbers above are what others can see: committed values only. The first run uses read committed, the second a snapshot.",
      },
      {
        kind: "matrix",
        title: "Can the rule be broken?",
        rowHeader: "Read, decide, then write",
        columns: ["Seat sold twice", "Nobody on duty", "Report mixes old and new"],
        rows: APPROACHES.map(([label, level, style]) => ({ label, cells: (["last-seat", "on-call", "report"] as const).map((s) => isolationCell(s, level, style)) })),
        caption: "Every order of two transactions was checked. The report reads two accounts, one after the other, while money moves between them. Names mislead: this snapshot level is what PostgreSQL calls repeatable read. MySQL's level of the same name lets the seat be sold twice. Serializable is modelled with locks; other databases detect the conflict later and also answer with an error.",
      },
    ],
    atTenX: `With ${10 * SALES} buyers per second for one show, all of them want the lock on **one row**. If a transaction holds it for 5 ms, that row allows ${count(1 / 0.005)} sales per second, no matter how large the machine is. So keep the transaction short: no call to the payment company while you hold the lock.

If that is not enough, split the row. Give each seat a row of its own and let buyers take any free one, skipping those that are locked. Or put a waiting room in front and let in only as many as the row can take.`,
    interviewSignal: `Name the race before you name the tool: "Two buyers can both read one seat left. So I decrease and check in one statement, and look at the number of changed rows."

- **SDE II:** sees the lost update, and prevents it with one statement or a lock.
- **Senior:** knows which faults each level allows, tells lost updates from write skew, and keeps transactions short.
- **Staff:** looks for the hot row before it hurts, and decides where a weaker level is fine and who has to know about it.`,
    mistakes: `- "It is in a transaction, so it is safe." On read committed that is not true for read, decide, write.
- Using serializable without retries. The error is part of the normal operation.
- Holding a lock while waiting for another service. One slow answer stops everybody who wants that row.`,
    furtherReading: "The documentation of your database on transaction isolation. The same names mean different things in different products.",
  },
  {
    id: "data-index",
    level: "H5",
    title: "Indexes: which one, and when it does not help",
    oneLiner: "I index for the query: first the columns compared with equals, then the one that is sorted.",
    cardTopic: "H5.index",
    requirement: `An orders table has **${count(ORDERS.rows / 1e6)} million rows** of ${ORDERS.rowBytes} bytes, about ${count((tablePages(ORDERS) * ORDERS.pageBytes) / 1e9)} GB. The most common query is "the newest ${LATEST} orders of this customer". There is an index on the customer.

A usual customer has ${USUAL} orders. A wholesaler has **${count(BIG)}**. Assume that nothing is in memory, that fetching one page of 8 KB takes ${DISK.randomRead * 1000} ms, and that reading straight through gives ${DISK.scanRate / 1e9} GB per second.`,
    predict: {
      question: `For a usual customer the query takes about ${secs(indexSeconds(ORDERS, DISK, USUAL))}. How long does it take for the wholesaler, with the same index?`,
      options: [`About ${secs(indexSeconds(ORDERS, DISK, BIG))}`, "About 5 ms as well", "About 50 ms", "About 1 s"],
      explain: `The index finds the ${count(BIG)} orders quickly. But it does not know which are the newest, so each order must be fetched and then sorted. They lie on nearly as many different pages, and each costs ${DISK.randomRead * 1000} ms. Reading the whole table would take ${secs(scanSeconds(ORDERS, DISK))}, which is hardly more.`,
    },
    options: [
      { name: "No index", how: "Read the whole table and keep what matches.", gain: "Nothing to maintain, and reading straight through is fast per row.", cost: `${secs(scanSeconds(ORDERS, DISK))} for every query here.`, pickWhen: "The table is small, or the query needs a good part of it, as reports do." },
      { name: "Index on the customer", how: "Find the customer's orders, fetch all of them, sort.", gain: "Quick for a usual customer.", cost: "Gets slower with every order that a customer places.", pickWhen: "Each value matches few rows, and you need all of them." },
      { name: "Index on customer and time", how: "Orders of one customer lie next to each other, sorted by time. Read the last few and stop.", gain: `About ${secs(newest)} for everyone, including the wholesaler.`, cost: "A larger index, and like any index it has to be updated with every new order.", pickWhen: "The query filters on one column and sorts by another. It fits here." },
      { name: "Covering index", how: "Add the columns that the query shows, so that the table is not visited at all.", gain: `Even all ${count(BIG)} orders take only ${secs(coveringSeconds(ORDERS, DISK, BIG))}.`, cost: "The data is stored twice, and changes to those columns must be written twice.", pickWhen: "One important query reads many rows but few columns." },
    ],
    decidingFactor: `**How many rows must be fetched, compared with how many are shown?** Fetching ${count(BIG)} to show ${LATEST} is the fault, and not the missing speed of the disk.

As a rule for the order of the columns: first those that are compared with "equals", then the one that is sorted or limited to a range. With these assumptions an index that has to visit the table beats reading everything only up to about ${short(even)} rows, or **${Number(((even / ORDERS.rows) * 100).toPrecision(1))} % of the table**. That share is higher if the pages are in memory, if the matching rows lie close together, or if many pages are fetched at once. Databases estimate this for each query, and may rightly ignore your index.`,
    figures: [
      {
        kind: "curve",
        title: "Time for one query",
        xLabel: "matching rows",
        yLabel: "time",
        xLog: true,
        yLog: true,
        xTicks: [1, 100, 10_000, 1_000_000, 10_000_000].map((at) => ({ at, label: short(at) })),
        yTicks: [0.0001, 0.001, 0.01, 0.1, 1, 10, 100, 1000].map((at) => ({ at, label: secs(at) })),
        series: LOOKUPS,
        ...printCurve(LOOKUPS, [USUAL, 10_000, BIG, 10_000_000], short, secs),
        caption: `Matching rows are spread at random over the table, nothing is in memory, and pages are fetched one at a time. ${ORDERS.fanout} index entries fit on a page. Real times are lower, but the shape stays.`,
      },
      {
        kind: "matrix",
        title: "How many index entries are read?",
        rowHeader: "Index on",
        columns: [`Newest ${LATEST} of a customer`, "A customer's last day", "Everybody's last day"],
        rows: INDEXES.map(([label, index]) => ({ label, cells: QUERIES.map((q) => readCell(index, q)) })),
        caption: `For a customer with ${USUAL} orders in ${DAYS} days. An index is sorted by its first column, and only within equal values by the second. So "customer, time" is no help for everybody's last day, and "time, customer" has to walk past the orders of all others. No index is good at all three.`,
      },
    ],
    atTenX: `With a billion rows, the index on customer and time still reads ${LATEST} entries. The tree gets one level at most, and its upper levels are in memory anyway. That is the strength of a good index: its cost follows the **answer** and not the table.

What gets worse is writing. Every new order changes the table and each of its indexes, at different places. With eight indexes that is nine places. When the indexes no longer fit in memory, each of these may need a read from the disk first. So look up which indexes nobody uses, and drop them.`,
    interviewSignal: `Say query and index together: "We read the newest ${LATEST} by customer, so the index is customer, then time descending. It reads ${LATEST} entries, however many orders there are."

- **SDE II:** adds an index for the main query, and gets the order of the columns right.
- **Senior:** explains when the database will not use it, reads a query plan, and counts what each index costs on writing.
- **Staff:** derives the indexes from the list of queries, plans how to build one on a live table, and removes those that are not needed.`,
    mistakes: `- An index on every column. The database mostly uses one per table and query, and all of them slow down writing.
- Testing with a usual customer only. The largest one is where it breaks.
- Wrapping the column in a function, as in \`LOWER(email) = ...\`. The index on \`email\` is sorted differently and cannot help.`,
  },
  {
    id: "data-engine",
    level: "H5",
    title: "B-tree or LSM tree: where the writes go",
    oneLiner: "A B-tree finds things in one place. An LSM tree writes far less when keys arrive in random order.",
    cardTopic: "H5.engine",
    requirement: `A payment company stores **${count(RECEIPTS)} receipts per second**, ${RECEIPT} bytes each, so only ${incoming} MB per second. Each receipt has a **random id**, and is later looked up by it. The store holds 1 TB.

It runs on a B-tree with pages of ${PAGE / 1024} KB. Changed pages are written to disk every ${CHECKPOINT / 60} minutes, and each change also goes to a log at once. The disk can write 200 MB per second.`,
    predict: {
      question: `${incoming} MB of new receipts arrive per second. How much does the B-tree write to disk per second?`,
      options: [`About ${count((1 + randomPages) * incoming)} MB`, "About 5 MB", "About 10 MB", "About 40 MB"],
      explain: `Random ids land on random pages. In ${CHECKPOINT / 60} minutes ${count((RECEIPTS * CHECKPOINT) / 1e6)} million receipts arrive, and the tree has ${count(TOTAL / PAGE / 1e6)} million pages, so hardly any page gets two of them. For each receipt of ${RECEIPT} bytes, a whole page of ${count(PAGE)} bytes is written. That is far more than this disk can do.`,
    },
    options: [
      { name: "B-tree, random ids", how: "Each row goes to its place in a sorted tree. The whole page is written again.", gain: "Every row is in one place, so reads and ranges are quick and predictable.", cost: `Writes ${count(1 + randomPages)} times the data here. Pages must also be read before they can be changed.`, pickWhen: "Many more reads than writes, or a tree that fits in memory. The usual choice for a relational database." },
      { name: "B-tree, ids in order of time", how: "Start the id with the time (such as UUIDv7). New rows then fill the last page.", gain: `Writes only ${Number((1 + inOrder).toFixed(1))} times the data, and pages are full.`, cost: "The id reveals when the row was made. All inserts meet on the last page, and with range sharding on the last shard.", pickWhen: "You may choose the id. Try this first: it needs no new database." },
      { name: "LSM tree, levelled", how: "Collect writes in memory and write them out as sorted runs. Merge often, so that each level is a single run.", gain: `Writes ${count(1 + levelled.writes)} times the data, and in long pieces, which disks like.`, cost: "Merging runs in the background and competes with your reads.", pickWhen: "Many writes with random keys, and reads matter as well." },
      { name: "LSM tree, tiered", how: "The same, but let several runs pile up on a level before merging them.", gain: `Writes only ${count(1 + tiered.writes)} times the data.`, cost: `A read may have to look through ${count(tiered.meanRuns)} runs on average. Merging a whole level needs a lot of free disk space.`, pickWhen: "Writes far outnumber reads: logs, events, measurements." },
    ],
    decidingFactor: `**Do the keys arrive in order or at random, and does the working set fit in memory?** With ordered keys a B-tree writes almost nothing extra, and the whole question goes away. With random keys and more data than memory, count the bytes: the B-tree needs ${count((1 + randomPages) * incoming)} MB per second, and an LSM tree ${count((1 + levelled.writes) * incoming)}.

The price of the LSM tree comes when reading. A key may be in any run, so a Bloom filter for each run answers "surely not here" from memory. With ${BITS} bits per key it is wrong in ${Number((maybe * 100).toPrecision(2))} % of cases, so even ${count(tiered.meanRuns)} runs cost only about ${Number((tiered.meanRuns * maybe).toPrecision(1))} useless reads per lookup. For a **range** of keys these filters do not help, and every run has to be read.`,
    figures: [
      {
        kind: "bars",
        title: "Written to disk",
        unit: `MB per second, for ${incoming} MB per second of new receipts`,
        parts: ["Log", "Table"],
        rows: [diskBar("B-tree, random ids", randomPages, "about one page per receipt"), diskBar("LSM tree, levelled", levelled.writes, `${levelled.levels} levels, each ${RATIO} times the one above`), diskBar("LSM tree, tiered", tiered.writes, `up to ${tiered.maxRuns} runs side by side`), diskBar("B-tree, ids in order of time", inOrder, "each page is written once, when it is full")],
        caption: `LSM: the average while the store fills up to 1 TB, with ${BUFFER / 1e6} MB collected in memory. All keys are different, and each merge takes a whole level. Real engines merge smaller pieces, so their figures differ, but not the order of the four. For the B-tree, page splits are left out.`,
      },
      {
        kind: "curve",
        title: "Merge more, or look in more places",
        xLabel: "size ratio between levels",
        yLabel: "times written, or runs",
        xLog: false,
        yLog: true,
        xTicks: [2, 5, 10, 15, 20].map((at) => ({ at, label: String(at) })),
        yTicks: [1, 3, 10, 30].map((at) => ({ at, label: String(at) })),
        series: TUNING,
        ...printCurve(TUNING, [2, 5, 10, 20], String, (v) => String(Number(v.toPrecision(2)))),
        caption: "The log is not counted, and the runs are averaged over the time in which the store fills up. At a ratio of 2 both ways are the same. From there, levelled buys fewer runs with more writing, and tiered buys less writing with more runs. You cannot have both.",
      },
    ],
    atTenX: `${count(10 * RECEIPTS)} receipts per second are still only ${10 * incoming} MB of new data, but ${count(10 * (1 + levelled.writes) * incoming)} MB of writes with the levelled LSM tree. That is too much for one disk, so the data is split over several machines.

The dangerous moment is when merging **falls behind**. Runs pile up, reads get slower, the disk fills, and in the end the engine slows down new writes to protect itself. This often shows only after hours of load, so test for longer than ten minutes, and watch how much is waiting to be merged.`,
    interviewSignal: `Give the reason, not the product: "Random ids and more data than memory, so a B-tree would rewrite a page for each row. If I may choose the id, I start it with the time. If not, I take an engine with an LSM tree."

- **SDE II:** knows that B-trees change pages in place, and that LSM trees write sorted runs and merge them.
- **Senior:** estimates the bytes written, and explains what Bloom filters can and cannot save.
- **Staff:** questions the random id first, and plans for the time when merging falls behind.`,
    mistakes: `- "LSM trees are faster." Faster at taking in random writes. For a range of keys, a B-tree usually has less work.
- Forgetting deletes. An LSM tree writes a marker, and the space comes back only when the runs are merged.
- Measuring an empty database. The figures get worse once the data is much larger than the memory.`,
  },
  {
    id: "data-model",
    level: "H5",
    title: "One page, how many lookups: join or copy",
    oneLiner: "I start from the queries. I copy what is read together and rarely changes, and look up the rest.",
    cardTopic: "H5.model",
    requirement: `A forum shows a page with a post, its author's name, and the newest **${COMMENTS} comments** with their authors' names. There are **${count(VIEWS)} page views per second**.

People change their name rarely, about **${RENAMES} times per second** over all users. An average user's name would be copied into ${COPIES} places. The most active user has written ${count(FAMOUS)} comments.`,
    predict: {
      question: `Names could be copied into each comment. A change of name then has to update ${COPIES} copies. How many page views per change does it take until copying needs fewer operations than looking the names up?`,
      options: [`About ${count(pays)}`, `About ${COPIES}`, `About ${count(VIEWS)}`, "About 100"],
      explain: `Each view saves ${pageOps("comments-inside", SHAPE).perView - 1} lookups: the author of the post and those of ${COMMENTS} comments. So ${COPIES} updates are paid back after ${COPIES} / ${pageOps("comments-inside", SHAPE).perView - 1} views. This forum has ${count(VIEWS / RENAMES)} views per change, so copying wins by far.`,
    },
    options: [
      { name: "Three tables, joined", how: "Posts, comments and users each have a table. The page is one query with joins.", gain: "Every fact is stored once. New questions can be answered later without moving data.", cost: `${pageOps("separate", SHAPE).perView} rows per page view. Hard to spread over several machines.`, pickWhen: "The questions still change, or facts must be right everywhere at once. Start here." },
      { name: "Comments inside the post", how: "One document holds the post and its comments. Names are looked up by user id.", gain: "One read for the text, and names are always fresh.", cost: "The document grows with every comment, and is rewritten each time.", pickWhen: "The parts belong to the whole, are read with it, and their number has a limit." },
      { name: "Names copied as well", how: "Each comment carries its author's name.", gain: "One read for the whole page.", cost: "A change of name has to find all copies. Until then, old names show.", pickWhen: "What you copy rarely changes, and an old value does no harm for a while. It fits here." },
      { name: "Keep the tables, cache the page", how: "Leave the data as it is, and store the finished page in a cache.", gain: "The source of truth stays clean, and the cache can be thrown away.", cost: "One more system, and the usual trouble with old entries.", pickWhen: "A few pages get most of the views, and the database is otherwise fine." },
    ],
    decidingFactor: `**How often is it read for each time it changes, and may an old value show for a while?** A name is read thousands of times per change, and an old one harms nobody. An account balance is the opposite.

The time a user was last seen changes much more often, say ${count(PRESENCE)} times per second. Copied into each comment, that would be ${count(perSecond("all-inside", PRESENCE))} operations per second, against ${count(perSecond("comments-inside", PRESENCE))} with lookups. So the answer can differ for **two fields of the same user**.`,
    figures: [
      {
        kind: "curve",
        title: "Operations per page view",
        xLabel: "page views per change",
        yLabel: "rows or documents touched",
        xLog: true,
        yLog: true,
        xTicks: [1, 10, 100, 1_000, 10_000].map((at) => ({ at, label: count(at) })),
        yTicks: [1, 10, 100, 1_000].map((at) => ({ at, label: count(at) })),
        series: MODEL_LINES,
        ...printCurve(MODEL_LINES, [1, 10, 100, 1_000], count, (v) => String(Number(v.toPrecision(2)))),
        caption: `Updates of copies are spread over the page views. All ${COMMENTS + 1} authors are different people. Operations are not time: a database can join ${pageOps("separate", SHAPE).perView} rows from memory in well under a millisecond. They count when the rows lie on different machines, or on disk.`,
      },
      {
        kind: "matrix",
        title: "What does each kind of store do well?",
        rowHeader: "Store",
        columns: ["Find by any field", "Change several records together", "Grows by adding machines"],
        rows: [
          { label: "Relational", cells: [good("yes, with an index"), good(), weak("reads yes, writes need sharding")] },
          { label: "Document", cells: [good("yes, with an index"), weak("one document; more at a price"), good()] },
          { label: "Key-value", cells: [weak("only by key"), weak("usually one key"), good()] },
          { label: "Wide-column", cells: [weak("only by the chosen key"), weak("rows with one partition key"), good()] },
          { label: "Search index", cells: [good("yes, and words in text"), weak("no"), good()] },
        ],
        caption: "Tendencies, not laws, and products differ. All of them find a record by its id. Distributed SQL databases offer all three columns and pay for it with slower writes, because machines have to agree.",
      },
    ],
    atTenX: `At ${count(10 * VIEWS)} views per second, three tables mean ${short(10 * perSecond("separate"))} row reads per second, and one document per page about ${count(10 * perSecond("all-inside"))} operations. The gap is what makes large sites copy.

Two things break first. When the most active user changes their name, **${count(FAMOUS)} comments** have to be updated. Do that in the background and in pieces, and accept that both names show for some minutes. And a post with 100,000 comments is no longer one document. Keep the newest ${COMMENTS} inside the post, and the others in a place of their own.`,
    interviewSignal: `Write down the queries before the tables: "The hot path is one page: a post, ${COMMENTS} comments, ${COMMENTS + 1} names. I keep the tables as the source of truth, and copy names into the comments, because a stale name is fine for a minute."

- **SDE II:** models the entities cleanly, and sees which query needs what.
- **Senior:** copies on purpose, says who updates the copies and how old they may get.
- **Staff:** begins with a plain relational database if the numbers allow it, and says at which load that would change.`,
    mistakes: `- Choosing the store before listing the queries. A key-value store cannot answer "all posts by this author" unless you planned for it.
- "Joins do not scale." On one machine with the right indexes they do for a long way. Joins **across machines** are the slow ones.
- Copying without an owner. Someone has to update the copies, and to find those that were missed.`,
  },
];
