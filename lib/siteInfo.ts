/** Static facts shown on the title screen. Pure data, no DOM. */

export interface Pillar {
  id: "lld" | "hld";
  title: string;
  blurb: string;
}

export const PILLARS: readonly Pillar[] = [
  {
    id: "lld",
    title: "The Workshop",
    blurb: "Write C++ by hand. Hidden behaviour tests judge it, then Change Storms test whether your design bends or breaks.",
  },
  {
    id: "hld",
    title: "The Siege",
    blurb: "Draw an architecture and watch it face real traffic and chaos in a simulator you can reason about.",
  },
];

export interface PlayableMode {
  href: string;
  title: string;
  blurb: string;
}

/** Routes that exist today, shown as live tiles on the title screen (paths are base-path relative). */
export const PLAYABLE_MODES: readonly PlayableMode[] = [
  { href: "/battle", title: "Concept battle", blurb: "Patternling cards: name the smell, pick the principle." },
  { href: "/workshop/library-management", title: "Workshop: Library", blurb: "Write C++ against hidden tests, then survive a Change Storm." },
  { href: "/workshop/parking-lot", title: "Workshop: Parking lot", blurb: "Fit rules, best-fit allocation and a pricing Change Storm." },
  { href: "/workshop/vending-machine", title: "Workshop: Vending machine", blurb: "The State pattern: coins, refusals that change nothing, and a maintenance-mode Change Storm." },
  { href: "/workshop/elevator-system", title: "Workshop: Elevator system", blurb: "State and Strategy: sweeping cars, a dispatch policy, and an out-of-service Change Storm." },
  { href: "/workshop/tic-tac-toe", title: "Workshop: Tic-tac-toe to Connect-N", blurb: "A small rules engine that must survive two Change Storms: any board size and line length, then undo." },
  { href: "/workshop/snake-and-ladder", title: "Workshop: Snake and Ladder", blurb: "An injected dice, links that must not chain, and two Change Storms: house rules for the end of the board, then players who leave." },
  { href: "/workshop/logger-framework", title: "Workshop: Logger framework", blurb: "Sinks and levels, a chain of handlers per sink, and two Change Storms: levels per category, then collapsing repeated lines." },
  { href: "/workshop/kv-store", title: "Workshop: Key-value store with TTL", blurb: "Expiry against an injected clock, then nested transactions with an undo journal and ordered prefix scans across two Change Storms." },
  { href: "/workshop/lru-lfu-cache", title: "Workshop: LRU / LFU cache", blurb: "Hash map plus recency list, then a pluggable eviction Strategy and a removal listener across two Change Storms." },
  { href: "/workshop/rate-limiter", title: "Workshop: Rate limiter library", blurb: "A token bucket with exact retry hints, then a sliding window and a global limit layered on top across two Change Storms." },
  { href: "/workshop/event-bus", title: "Workshop: Event bus (pub-sub)", blurb: "Observer with topics: what a handler may do mid-delivery, then wildcard topics and per-subscriber filters across two Change Storms." },
  { href: "/workshop/notification-service", title: "Workshop: Notification service", blurb: "Channels behind a Strategy, templates and exact retry backoff, then a fallback chain and idempotency keys across two Change Storms." },
  { href: "/workshop/splitwise", title: "Workshop: Splitwise (expense sharing)", blurb: "Integer cents and an exact remainder rule, a ledger of directed debts, then exact and percent splits and greedy debt simplification across two Change Storms." },
  { href: "/workshop/atm", title: "Workshop: ATM (cash machine)", blurb: "A State machine with per-card PIN counters, a chain of note handlers whose order is the algorithm, then an exact fewest-notes search and daily limits across two Change Storms." },
  { href: "/workshop/ticket-booking", title: "Workshop: Movie ticket booking", blurb: "Seat holds that expire against an injected clock with no sweeper, a late confirm that must never steal a seat, then best-seat selection and a per-user limit across two Change Storms." },
  { href: "/workshop/shopping-cart", title: "Workshop: Shopping cart and discount engine", blurb: "A cart that holds no stock, all-or-nothing checkout and exact cancels, then coupons as a Decorator-and-Strategy discount engine and order-sensitive stacking across two Change Storms." },
  { href: "/workshop/payment-processor", title: "Workshop: Payment processor", blurb: "Idempotency keys that replay final answers and refuse a reused key, a retry loop that only repeats temporary errors under one key, then refunds and expiring keys across two Change Storms." },
  { href: "/workshop/text-editor", title: "Workshop: Text editor with undo/redo", blurb: "Commands that restore the cursor as well as the text, a history that forgets the oldest step, then undo groups as a Composite and word-sized typing runs behind a merge Strategy across two Change Storms." },
  { href: "/workshop/file-system", title: "Workshop: In-memory file system", blurb: "A Composite tree behind one path resolver with textual dot-dot and exact error order, then name-pattern search and symbolic links with a hop limit across two Change Storms." },
  { href: "/workshop/spreadsheet", title: "Workshop: Spreadsheet with formulas", blurb: "A formula parser that builds an expression tree, a dependency graph that recalculates only what changed, once each and in order, and cycles refused without a trace, then range functions and change listeners across two Change Storms." },
  { href: "/workshop/task-scheduler", title: "Workshop: Task scheduler (cron)", blurb: "Jobs ordered by time, then priority, then first come, run from a live queue so a running job can add and cancel work, then recurring series at a fixed rate and per-series catch-up policies when time jumps." },
  { href: "/workshop/job-queue", title: "Workshop: Job queue with retries and a dead-letter queue", blurb: "Attempts ordered by time then first come, exponential backoff measured from each failed attempt, jobs that die into a dead-letter queue, then per-job retry policies and fatal failures with redrive." },
  { href: "/workshop/chess", title: "Workshop: Chess", blurb: "Each piece as its own movement rule, check found by asking every enemy what it attacks and legality tried on a copy of the position, with checkmate and stalemate told apart, then castling and en passant as extensions and undo as a whole-state restore across two Change Storms." },
  { href: "/workshop/card-game", title: "Workshop: Card game framework", blurb: "A round skeleton fixed once as a Template Method with hooks for the deal, the decisions, the dealer and the result, Twenty-One on top of it, then house rules as data and a second game that costs one class across two Change Storms." },
  { href: "/workshop/brokerage", title: "Workshop: Stock brokerage", blurb: "Accounts, market orders at the current quote and FIFO tax lots with cents that always add up, then commissions with a written rounding rule and splits and dividends across two Change Storms." },
  { href: "/workshop/meeting-rooms", title: "Workshop: Meeting room scheduler", blurb: "Rooms booked by the minute over half-open spans so back-to-back meetings share a room, then automatic best-fit room choice and all-or-nothing repeating bookings across two Change Storms." },
  { href: "/workshop/qa-site", title: "Workshop: Stack Overflow-lite", blurb: "A question-and-answer site whose reputation is derived from the votes and acceptances that stand, then a daily cap on vote points and authors deleting posts across two Change Storms." },
  { href: "/workshop/scoreboard", title: "Workshop: Cricket scoreboard", blurb: "A ball-by-ball cricket scoreboard that tells its subscribed screens what happened (Observer with weak listeners), then bowlers with their figures and an umpire's undo rebuilt from the scorer's log across two Change Storms." },
  { href: "/workshop/workflow-engine", title: "Workshop: Workflow engine", blurb: "An engine that runs a DAG of steps for pulling workers, with cycle checks that know a diamond from a loop, retries, and failures that skip only what depends on them, then attempt timeouts and a saga that undoes its finished steps across two Change Storms." },
  { href: "/workshop/connection-pool", title: "Workshop: Connection pool", blurb: "A pool that lends database connections through RAII leases that may outlive it, and closes the stale, old and broken ones by one rule, then a fair waiting queue with timeouts and a warm floor of open connections across two Change Storms." },
  { href: "/workshop/circuit-breaker", title: "Workshop: Circuit breaker library", blurb: "A breaker with three states that stops calling a failing dependency and probes it back to health (State, with tickets that make late reports harmless), then a failure-rate trigger and growing open periods across two Change Storms." },
  { href: "/workshop/order-book", title: "Workshop: Order book", blurb: "A matching engine with price-time priority: one matching rule, ordered price levels, an id ledger and an index, then time in force as small policies and amends that keep or lose their place across two Change Storms." },
  { href: "/workshop/hotel-booking", title: "Workshop: Hotel booking", blurb: "Rooms counted per night over half-open stays so back-to-back guests never clash and a failed booking changes nothing, then seasonal prices and tiered refunds across two Change Storms." },
  { href: "/workshop/car-rental", title: "Workshop: Car rental", blurb: "Promises counted by the busiest hour, physical cars handed over at the counter and brought back early or late, then late fees and a rotating fleet across two Change Storms." },
  { href: "/workshop/ride-sharing", title: "Workshop: Ride sharing", blurb: "Nearest-driver matching and a table-driven trip state machine, then surge pricing and drivers who decline across two Change Storms." },
  { href: "/workshop/food-delivery", title: "Workshop: Food delivery", blurb: "An order state machine with an Observer feed, a courier queue that serves the oldest order first and cancellation fees by stage, then promo codes and kitchen capacity across two Change Storms." },
  { href: "/mock", title: "Machine-coding mock", blurb: "90 minutes in Interview mode: no hints, counts-only tests, two storms, then the interviewer questions your code and fills in a scorecard." },
  { href: "/forge-estimates", title: "Fermi Forge", blurb: "Size a system on the back of an envelope: traffic, storage, bandwidth, servers. Wrong turns are named, and every replay has new numbers." },
  { href: "/battle?deck=fermi-numbers", title: "Numbers to Know battle", blurb: "28 cards on powers of two, conversions, latency and nines: the figures to have ready before you estimate." },
  { href: "/battle?deck=network-heights", title: "Network Heights battle", blurb: "51 cards on networks: DNS, TCP and UDP, TLS, HTTP versions, live updates, CDNs, proxies and gateways." },
  { href: "/battle?deck=balancer-junction", title: "Load Balancer Junction battle", blurb: "45 cards on spreading load: layer 4 and 7, algorithms, health checks, sticky sessions, regions and autoscaling." },
  { href: "/battle?deck=cache-caverns", title: "Cache Caverns battle", blurb: "42 cards on caching: write patterns, invalidation races, stampedes, eviction and what a hit ratio is worth." },
  { href: "/battle?deck=data-vaults", title: "Data Vaults battle", blurb: "47 cards on databases: choosing a store, indexes, storage engines, transactions, data modelling and vector search." },
  { href: "/battle?deck=shard-archipelago", title: "Shard Archipelago battle", blurb: "38 cards on sharding: partition keys, consistent hashing, hot keys, cross-shard queries and moving data without downtime." },
  { href: "/battle?deck=replication-mirrors", title: "Replication Mirrors battle", blurb: "41 cards on replication: lag, failover, split brain, quorums, write conflicts and what consistency models promise." },
  { href: "/battle?deck=message-harbor", title: "Message Harbor battle", blurb: "44 cards on messaging: queues and logs, ordering, delivery guarantees, retries, the outbox, sagas and streams." },
  { href: "/battle?deck=api-forge", title: "API Forge battle", blurb: "51 cards on API design: methods and errors, paging, idempotency keys, rate limits, sessions and tokens, webhooks and versions." },
  { href: "/battle?deck=consensus-citadel", title: "Consensus Citadel battle", blurb: "47 cards on agreeing: failures, Raft, elections, clocks and order, locks, gossip and unique ids." },
  { href: "/battle?deck=reliability-ramparts", title: "Reliability Ramparts battle", blurb: "43 cards on reliability: timeouts, retry storms, circuit breakers, load shedding, redundancy and safe releases." },
  { href: "/battle?deck=observatory-gate", title: "Observatory and Security Gate battle", blurb: "47 cards on watching and protecting a system: metrics, logs, traces, alarms, incidents, access, secrets and abuse." },
  { href: "/battle?deck=platform-badlands", title: "Platform Port and Big Data Badlands battle", blurb: "54 cards on platforms and big data: splitting services, containers, costs, search, places, sketches, batch and stream." },
  { href: "/refactor", title: "Refactor Arena", blurb: "Legacy C++ that works but smells: restructure it under a green test suite until the hidden goal tests pass, with a diff a reviewer can read." },
  { href: "/board", title: "Design Board drills", blurb: "Draw the classes for a short brief, tag who owns each responsibility, then compare with a reference." },
  { href: "/race", title: "Race Hunter", blurb: "Schedule threads step by step to break a program, then let the explorer check every interleaving of the fix." },
  { href: "/learn", title: "Lessons", blurb: "SOLID in C++: smell, before/after code, interview phrasing, and the cost of overdoing it." },
  { href: "/battle?deck=solid-square", title: "SOLID Square battle", blurb: "43 cards on SRP, OCP, LSP, ISP and DIP, with the over-application costs." },
  { href: "/battle?trainer=sable-quill", title: "Sable Quill duel", blurb: "Six cards on SRP, cohesion, OCP, KISS and DRY." },
  { href: "/battle?trainer=rook-ferris", title: "Rook Ferris duel", blurb: "Six cards on DIP, ISP, LSP and coupling." },
  { href: "/battle?trainer=dova-kiln", title: "Dova Kiln duel", blurb: "Six cards on Factory Method, Abstract Factory and Builder." },
  { href: "/battle?trainer=bram-cask", title: "Bram Cask duel", blurb: "Six cards on Prototype, Singleton, Object Pool and DI." },
  { href: "/battle?trainer=nerys-quay", title: "Nerys Quay duel", blurb: "Six cards on Adapter, Facade and Proxy." },
  { href: "/battle?trainer=tobin-reef", title: "Tobin Reef duel", blurb: "Six cards on Composite, Decorator, Bridge and Flyweight." },
  { href: "/battle?trainer=ilsa-cue", title: "Ilsa Cue duel", blurb: "Six cards on Strategy, Observer, Command and State." },
  { href: "/battle?trainer=perrin-wick", title: "Perrin Wick duel", blurb: "Six cards on Template Method, Iterator, Chain of Responsibility and Mediator." },
  { href: "/battle?trainer=wren-latch", title: "Wren Latch duel", blurb: "Six cards on threads, mutexes and condition variables." },
  { href: "/battle?trainer=pike-tallow", title: "Pike Tallow duel", blurb: "Six cards on atomics, deadlock and thread pools." },
  { href: "/review", title: "Daily Review", blurb: "Spaced cards, one estimate and one question on a past design a day: misses return soon, mastered cards drift away, overdue ones rust." },
  { href: "/party", title: "Party: design battles", blurb: "Match a Patternling to a design smell; super picks befriend it." },
  { href: "/battle/master", title: "Old Town master", blurb: "Warden Hollis Vane: cards, a build and a smell boss." },
  { href: "/battle/master?master=solid-square", title: "Principle Hall master", blurb: "Provost Marlow: concepts, a refactor of your choice and a smell boss." },
  { href: "/battle/master?master=creational-foundry", title: "Foundry master", blurb: "Foreman Corvo: concepts, one of six builds and a smell boss." },
  { href: "/battle/master?master=structural-bridges", title: "Bridges master", blurb: "Harbourmaster Vale: concepts, one of seven structures and a smell boss." },
  { href: "/battle/master?master=behavioural-theatre", title: "Theatre master", blurb: "Director Voss: concepts, one of eleven patterns and a smell boss." },
  { href: "/battle/master?master=concurrency-docks", title: "Docks master", blurb: "Dockmaster Halyard: concepts, one of five concurrency builds and a smell boss." },
  { href: "/battle?deck=behavioural-theatre", title: "Behavioural Theatre battle", blurb: "30 cards on Strategy, Observer, Command, State, Template Method and Iterator." },
];

/** Routes planned in ARCH §7 that are not built yet, shown as locked tiles. */
export const UPCOMING_MODES: readonly string[] = ["Siege case studies", "System-design mocks"];

export function basePathed(path: string, base = process.env.NEXT_PUBLIC_BASE_PATH ?? ""): string {
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
