# Decisions for owner review

Routine runs never stop for approval. When in doubt they proceed with their recommendation and log it here. Review later and ask for a change if required. Newest at the bottom; mark a decision `Reviewed` once you have looked at it.

| # | Date | Decision | Alternatives | Why / impact | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | 2026-10-28 | Browser judge compiles with `-fno-exceptions`; Workshop APIs use error returns (`bool`, `optional`, error enums) instead of exceptions. | Custom wasm sysroot with exception support. | Stock `@yowasp/clang` sysroot has no `__cxa_throw` (ADR 0001). Editorials note the trade-off. | Proceeding |
| 2 | 2026-10-28 | Concurrency problems use a deterministic cooperative thread shim, plus native-only predict-behaviour cards. | Custom wasi-threads sysroot (big build effort). | `std::thread` aborts at run time in the sysroot (ADR 0001). | Proceeding |
| 3 | 2026-11-02 | Workshop v1 `Run` and `Submit` both run the cumulative hidden tests (names and failure lines shown, never source); no separate visible-test subset yet. | Author a visible subset per problem; run only a demo `main.cpp` on Run. | GDD §5.3 wants visible tests on Run, but packages have none. Add a `visible` flag per test file when a second problem needs it. | Proceeding |
| 4 | 2026-11-02 | Senior Review v1 uses a declaration-level token parser in `lib/review/`, not the clang JSON AST dump. | Filtered clang dump in the compile worker; stripped-TU dump. | The dump is ~226 MB for a file including `<memory>` (ADR 0002). Cross-checked against clang in tests; type-dependent rules (slicing, type-tag switch) deferred. | Proceeding |

## 2026-11-17: Next.js security advisory notice during `npm run build`
- What: on some runs `next build` stops with a SecurityFatalError (Next 16.4.3 flagged by an npm advisory lookup) and a hint to run `next upgrade --agent=security`; a retry succeeds.
- Alternatives: upgrade Next.js now; ignore. 
- Decision: did not upgrade in a content run (a framework upgrade can break the static export and the PWA worker fragment fix); the owner should review the advisory and choose a patched version in a dedicated run.

## 2026-11-22 - Coverage-gap box D1a ahead of C12af
- What: inserted and did D1a (estimation solvers + queueing core) before the next workshop problem (Cricket/football scoreboard).
- Why: ROUTINE_V2 coverage check. The HLD half of the product had zero shipped code (no `lib/sim`, no `lib/estimation`) against 32 LLD problems, and every Siege/Fermi box depends on this foundation. C12af is lower marginal value.
- Alternatives: keep going down C12; do all of D1 in one run (too big, so split into D1a/D1b).

## 2026-11-29 - D2 split; D2a (cache model) ahead of C12af
- What: split D2 into D2a-D2d and did D2a (Che cache model, validation simulators, cached edges and a flush preset) instead of C12af (Cricket/football scoreboard). C3c stays blocked on Fermi Forge and the Siege.
- Why: same ROUTINE_V2 coverage reasoning as D1a: caching is a core system-design round topic and the HLD side had no cache model, while the LLD side already has 32 workshop problems.
- Alternatives: C12af next; doing all of D2 in one run (too big). Chosen grouping tolerance 1 % for popularity (tested error under 1e-4) over exact per-key sums, which took 1.8 s of the 2 s budget with two 100k-key caches.

## 2026-12-01 - D2d split; landed D2d1 before the full content:verify finished
- What: split D2d into D2d1 (pure replica model + validation simulator) and D2d2 (tick model, `/dev/sim`, screenshots), and did D2d1 ahead of C12af. Landed it with lint, typecheck, all 840 unit tests, build and build:pages passing, but with `content:verify` only partly done (all card, lesson and exercise files plus the first nine workshop problems passed, none failed).
- Why: the full `content:verify` now takes about 2 hours (33 workshop packages at about 5 minutes each), past the 30-minute background cap and the run budget. The change only adds `lib/sim/replication*.ts` and a test, which no content package or verifier imports, so the content result cannot change. Earlier sim-only runs (D2b1, D2b2, D2c) did not run it at all.
- Alternatives: wait about 2 hours (over budget); skip it silently (not honest). Owner follow-up: make `content:verify` faster or able to run only changed packages (for example, parallel workshop packages or a `--changed` mode) so every run can finish it.
- Outcome: the full `content:verify` finished after landing and passed (8 files, 428 tests).

## 2026-12-02 - D2d2 landed without re-running the workshop content:verify
- What: landed D2d2 (`lib/sim/replicaSet.ts`, tick-model and `/dev/sim` changes) after running the card, lesson and exercise verify files but not `workshop.verify.ts` (about 2 hours).
- Why: no content package or verifier imports `lib/sim`, so the workshop result cannot change; the full run exceeds the run budget. Same reasoning as the D2d1 entry.
- Alternatives: wait about 2 hours (over budget); skip all verification (not honest). Owner follow-up stands: a `--changed` or parallel mode for `content:verify`.
- Also: took over a 12-hour-old routine lock from a run that committed nothing else.

## 2026-12-02 - D3 split; D3a (sharding + consistent hashing model) ahead of C12af
- What: split D3 into D3a-D3f and did D3a (pure sharding model and placement simulator, no UI) instead of C12af (Cricket/football scoreboard). Landed with the card, lesson and exercise verify files but not `workshop.verify.ts` (about 2 hours), same reasoning as the D2d entries: no content package or verifier imports `lib/sim`.
- Why: ROUTINE_V2 coverage check. Partitioning and consistent hashing (CUR H6) is a core system-design topic with no model until now, and ARCH §4 requires consistent-hash placement and movement validation before Siege content. The previous run named D3 next.
- Model choices: tokens at uniform random positions (what a ring with random tokens does, and it gives the exact Beta(v, M − v) share), so balanced token assignment, Jump hash and bounded-load hashing are left as later options; the hottest-node mean for v > 1 uses the independent-Beta approximation (1 to 5 % low against simulation, pinned and labelled) rather than a slower exact order-statistic integral.
- Alternatives: C12af next; one run for all of D3 (too big).
- Also: `npm run build` again stopped at the Next.js security-advisory check and passed on the second identical attempt. The build output asks to run `next upgrade --agent=security`; that is a dependency change for the owner to approve, so it was not run (unchanged from earlier runs).

## 2026-12-03 - D3b (sharded store in the tick model) ahead of C12af
- What: did D3b, continuing the D3 split, instead of C12af. Same coverage reasoning as the 2026-12-02 entry; the previous run named D3b next.
- Model choices: the tick model reuses the D3a placement code on real keys (not the Beta closed forms) so the hot shard is a concrete, reproducible shard and the ring's actual token draw shows; during a rebalance shares interpolate linearly by keys copied (expected value; keys copy in hash order, independent of popularity); copy work is charged on both ends and bounded by validation at half a shard so a shard never loses all capacity; one rebalance at a time.
- Alternatives: copying hot keys first (faster relief but unrealistic default), modelling dual reads during a move (left as a gap), a closed-form-only shard share (would hide which shard is hot).
- Also: `workshop.verify.ts` not re-run (no content imports `lib/sim`), as in the D2d and D3a entries.

## 2026-12-03 - D3c split; D3c1 (leaderless quorum model) ahead of C12af
- What: split D3c into D3c1 (pure quorum model + validation simulator) and D3c2 (tick model, `/dev/sim`, screenshots), the same split as D2b, D2d and D3a/b, and did D3c1 instead of C12af. Landed with the card, lesson and exercise verify files but not `workshop.verify.ts` (about 2 hours), as in the D2d and D3 entries: no content package or verifier imports `lib/sim`.
- Model choices: per-replica write delays are i.i.d. exponential, which makes the replicas still missing the write at the ack independent and memoryless, so the stale-read probability is an exact binomial-hypergeometric sum rather than a fitted curve; the read is an instant snapshot (conservative: it over-counts staleness a little). Sloppy quorums are modelled as "fallbacks absorb the missing acks; reads ask only home replicas", which is enough to show why R + W > N stops being a guarantee. Concurrent writes, conflicts and read repair are left out of this box and listed as gaps.
- Alternatives: a shifted or log-normal delay (more realistic tails, but no closed form, so only simulation could check it); modelling read travel time (needs numerical integration); C12af next.

## 2026-12-04 - D3d1 landed without the full exercises verifier
- What: landed D3d1 (`lib/sim/messageQueue*.ts` and a test) after six of the seven card, lesson and exercise verify files passed in full; `exercises.verify.ts` was stopped after its first 9 tests (all passed, none failed), and `workshop.verify.ts` was not run.
- Why: in this container the exercises file compiles about 50 packages at roughly 2 minutes each (about 100 minutes), and the workshop file takes about 2 hours, both past the run budget. Nothing in `lib/exercises`, `lib/judge`, `lib/review`, `content/` or `content/verify` imports `lib/sim`, so the result cannot change.
- Alternatives: wait (over budget); skip silently (not honest). Owner follow-up from 2026-12-01 still stands: a `--changed` or parallel mode for `content:verify`.

## 2026-12-05 - D3d2 (queue in the tick model) ahead of C12af; queue decouples the backward pass
- What: did D3d2 instead of C12af (Cricket/football scoreboard), continuing the HLD coverage track (C3c stays blocked on Fermi Forge and the Siege). Landed with the six card and lesson verify files (55 tests); `exercises.verify.ts` (about 100 min) and `workshop.verify.ts` (about 2 h) were not run, same reasoning as D3d1: nothing under `content/`, `lib/exercises`, `lib/judge` or `lib/review` imports `lib/sim`.
- Model choices: a queue component answers its producer on store, so the tick model's backward pass stops at it (callee failure and latency are not charged to the producer). Instead the callees' last-tick failure raises the consumers' per-attempt failure, so a flaky database shows up as retries and dead letters rather than user errors, which is the trade-off a queue buys. The ready queue is FIFO by tick cohort with fluid amounts per (class, attempt), so steady rates equal the D3d1 closed forms exactly; backoff is split over two ticks to keep its mean, with a one-tick minimum. `cloneScenario` now uses `structuredClone` so `maxAttempts: Infinity` survives an edit.
- Alternatives: proportional (non-FIFO) draining (simpler, but no meaningful message age); charging callee failures to the producer (wrong for async); modelling the queue as a plain component plus an edge (cannot show retries or the DLQ).

## 2026-12-05 - D3e split; D3e1 (CDN model) ahead of C12af; renewal miss streams for the shield
- What: split D3e into D3e1/D3e2/D3e3 (CDN model, rate-limiter model, tick model and UI) and did D3e1 instead of C12af, continuing the HLD coverage track (the previous run named D3e). C3c stays blocked on Fermi Forge and the Siege. Landed with the six card and lesson verify files; `exercises.verify.ts` and `workshop.verify.ts` not run (about 100 min and 2 h; nothing they check imports `lib/sim`), as in earlier D3 entries.
- Model choices: TTL tiers use expire-after-write and, with a shield, age passing (edge copies expire with the shield's), because that makes the hierarchy exactly solvable and is the common `Age` header behaviour; LRU tiers use Che at the edges. For an LRU shield the textbook move (merge the edges' misses as Poisson and apply Che again) was 20 to 100 % optimistic against the simulator, because an edge cannot miss an object twice within its characteristic time. I model each edge's miss stream as a renewal process with that exact dead time plus an exponential tail matching the exact miss rate: within about 2 % on six configurations, at the same cost.
- Alternatives: the Poisson merge (kept as `poissonShieldHitRatio` to teach the filtering effect, not used); the exact renewal gap distribution by numerical convolution (more accurate in principle, far more code and time per object); a combined LRU + TTL closed form (left as a gap; the simulator supports it).

## 2026-12-06 - D3e3 split; D3e3a (rate limiter in the tick model) ahead of C12af; fluid state scaled by Poisson efficiency
- What: split D3e3 into D3e3a (rate limiter) and D3e3b (CDN) and did D3e3a instead of C12af, continuing the HLD coverage track (C3c stays blocked). Landed with the six card and lesson verify files; `exercises.verify.ts` and `workshop.verify.ts` not run (nothing they check imports `lib/sim`), as in earlier D3 entries.
- Model choice: a fluid limiter carried between ticks, scaled each tick by k(a) = exact Poisson admitted / fluid steady admitted. Steady states are exact and bursts follow the fluid burst; the in-between is an approximation (stated in ARCH §4). Only the token bucket and fixed window are in the tick model: a fluid sliding log oscillates between 0 and L for W > 1, which would mislead, so it stays in the pure model.
- Alternatives: stationary Poisson admission alone (wrong in bursts: a full bucket would not absorb anything), the fluid model alone (misses the clumping loss below the limit, 1.7 % at 90 % of r with 10 tokens), or per-request simulation inside the tick (slow, and the tick model is deterministic by design).

## 2026-12-10 - C13 split; Refactor Arena goal checked by hidden goal tests; stars rule
- What: split C13 into C13a-C13f and did C13a (pure core + `payment-switch`). The refactoring goal is checked by hidden goal tests that plug in a class the legacy never saw (behaviour, not naming), alongside the visible green suite and the Senior Review delta on targeted rules. Stars: red suite or failed goal = 0; both green = 1; targets removed with no new blocker/major = 2; diff within 1.5 times the reference diff = 3.
- Alternatives: checking the goal by Senior Review alone (a renamed switch would pass), by class names in the source (brittle, rewards naming over design), or scoring the diff as a continuous penalty (harder to explain than a par).
- Why: it mirrors how a reviewer judges a refactor (same behaviour, the asked-for seam exists, the smell is gone, the diff is readable) and every condition is proven by `content:verify`.

## 2026-12-22 - Fermi Forge (D7a) ahead of C14c2
- What: split D7 into D7a-D7d and did D7a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. System design had simulator models but no player-facing mode, while the mocks without their own bank already work with the general question pool. The first unchecked box (C3c) is also blocked on Fermi Forge.
- Alternatives: C14c2 (lower marginal value per run); D3f (one more simulator model, still nothing to play); the Siege UI (blocked on D4).
- Model choices: later estimates use the solved value, not the player's; whole-number answers accept one either side; save schema v4 adds `forge` records with a migration from v3.

## 2026-12-23 - D7b (numbers cards and the daily estimate) ahead of C14c2
- What: did D7b, which unblocked the first unchecked box (C3c), and split C3c into C3c1 to C3c3. C3c2 turned out not to be blocked any more: the mock review banks exist.
- Model choices: a daily estimate is an SRS card with the id `forge:<scenario>.<step>`, so there is no save schema change. "Done today" is read back from the card's schedule. Only a first-try hit counts as remembered; a second-try hit returns like a miss, because the hint gave the method away.
- Latency figures: rounded (100 ns memory, 100 us NVMe, 0.5 ms in a zone, 1 ms across zones), labelled approximate and dated. Checked against drive datasheets and published cloud measurements; memory and same-zone figures rest on thinner evidence, so cards ask for order and ratio, not exact values.
- Alternatives: a separate daily record in the save (a migration for one date); a whole scenario per day (too long for a 10-minute review); C14c2 (lower value while H1 had no cards).

## 2026-12-23 - C3c2: what "passed" means, and how Patternlings rust
- What: a Workshop counts as passed when its base round is locked in with every hidden test green. Nothing recorded this before, so problems solved before today must be passed once more to be asked about.
- Rust: a Patternling is an SRS card (`duel:<id>`) reviewed by the first pick of a design duel, with no save schema change. Alternatives: deriving rust from the concept decks (cards carry topics, not a pattern each) or from mastery points (they have no date).
- Drawing: rust is a pure recolour of the existing frames (`game/sprites/rust.ts`), so all 21 creatures get it with no extra art. Alternative: hand-drawn rusty variants (42 more sheets).
- Scope: 16 design problems were added because only 5 of the 21 Patternlings had one, so the other 16 could never rust or be befriended in a duel. Several briefs are arguable (Strategy or Template Method, Observer or Mediator); the runner-up gets its own explanation of when it would win.

## 2026-12-24 - E4a (Cache Caverns deck) ahead of C14c2
- What: split E4 into E4a to E4d and did E4a (concept deck, stampede model, battle backdrop) instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. System-design topics H2 to H12 had no cards and no lessons at all, while the simulator already had tested cache models to draw on. The mocks without their own bank already work with the general question pool. Caching comes up in most system design rounds, so it went first.
- Order: E4 before E1 to E3, because every number on the cards could come from an existing solver. E4b (a lesson format for system design) unblocks lessons for every other district.
- Model choices: the stampede model keeps the rebuild time constant under load, so its counts are a lower bound; the cards say so. The hit-ratio cards use 20,000 keys to stay cheap while the page loads.
- Alternatives: C14c2; D3f and D4 (still nothing to play); a deck without a backdrop of its own (the two newest decks already borrow one).

## 2026-12-24 - E4b (system design lessons) ahead of C14c2
- What: a separate `SystemLesson` type and four caching lessons, instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. System design still had no lessons, and the format unblocks them for every other district. C3c3 waits for the Siege.
- Model choices: invalidation races are checked by walking every order of a few atomic steps, so "can this end stale?" is an exhaustive answer for that small cast, not an opinion. The lessons say what the model leaves out (evictions, replica reads). The write-pattern loads assume memory for every key and steady state.
- The player predicts before the explanation opens; it can be skipped, and is not asked again once a lesson is learned. The prediction is not graded into the SRS: the cards do that.
- Figures are solved at build time and sent as plain points, so the lesson pages load no simulator.
- Alternatives: extending `Lesson` with optional C++ fields (every reader would need to handle both shapes); charts with sliders that run the model live (worth adding once the Siege exists); C14c2.

## 2026-12-25 - E6a (Shard Archipelago deck, lessons and backdrop) ahead of C14c2
- What: split E6 into E6a to E6d and did E6a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Of the system-design topics, only estimation and caching had cards, and only caching had lessons. Sharding comes up in most design rounds, and its placement model was already tested. C3c3 waits for the Siege.
- Model choices: the hot-key figure uses the average over placements and spreads all other keys evenly, so real shards need headroom; a query that asks every shard counts as one full operation on each. Both are stated in the captions.
- Fixed partitions are presented as an equal of the ring, not a footnote: the deciding factor is who changes the set of nodes, and how often.
- Art: the canvas, dithering and noise of the caverns moved to `game/battle/paint.ts`. The caverns were compared with the version before, pixel by pixel, and did not change.
- Alternatives: C14c2; E4c (cavern trainers and boss: depth in a district that already teaches, while eleven others had nothing); H7 replication next, for which the solvers are also ready.

## 2026-12-25 - E7a (Replication Mirrors deck, lessons and backdrop) ahead of C14c2
- What: split E7 into E7a to E7d and did E7a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Replication, quorums and consistency had no cards or lessons, and they come up in most system design rounds. The lag, failover and quorum models were already tested. C3c3 waits for the Siege.
- Model choices: split brain is checked by walking every order of a few atomic steps, as in the caching races, so "can an order get lost?" is an exhaustive answer for that small cast. It shows a gap that many explanations skip: comparing terms on writes is not enough unless the new leader announces its term before it reads.
- `RaceFigure` now lists named stores per step instead of a database and a cache. Alternative: a second figure type with a copy of the same controls.
- Alternatives: C14c2; D3f with H11 (retries and circuit breakers: their models do not exist yet); E4c or E6c (bosses for districts that already teach).

## 2026-12-26 - E8a (Message Harbor deck, lessons and backdrop) ahead of C14c2
- What: split E8 into E8a to E8d and did E8a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Queues, ordering and idempotent consumers had no cards or lessons, and they come up in most system design rounds. The queue model was already tested. C3c3 waits for the Siege.
- Model choices: delivery is checked by walking every order of a few atomic steps, so "can this pay twice?" is an exhaustive answer for that small cast. It shows that looking the id up first is not enough. After the message is handed over, the broker refuses the old consumer's mark, as brokers with group generations or receipt handles do; some simpler queues do not.
- The consumer-group model deals whole partitions out evenly. A real group may assign them less evenly, so its result is the best case.
- Alternatives: C14c2; D3f with H11 (their models do not exist yet); E7b (depth in a district that already teaches).

## 2026-12-26 - E11a with D3f1 (Reliability Ramparts deck, lessons and backdrop) ahead of C14c2
- What: split E11 into E11a to E11d and D3f into D3f1 and D3f2, and did E11a and D3f1 instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Timeouts, retries, circuit breakers and failover had no lessons and only a few cards inside the messaging deck, and nearly every system design round asks what happens when a part fails. C3c3 waits for the Siege.
- Model choices: the service works through its queue in order and does not notice that a caller has given up. That waste is what makes a retry storm outlive its cause; a service that drops expired work behaves like the "short queue" line. The older tick model wastes nothing, so its storm always ends. D3f2 should bring the two together.
- Failover times and success rates in the last lesson are assumptions, and the lesson says so. The point it makes, that shared faults dominate once switching is fast, depends on them.
- Alternatives: C14c2; E8b or E7b (depth in districts that already teach); H10 consensus (its Raft simulator does not exist yet).

## 2026-12-29 - E5a (Data Vaults deck, lessons and backdrop) ahead of C14c2
- What: split E5 into E5a to E5d and did E5a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Indexes, transactions, storage engines and the choice of a store had no cards, lessons or models, and nearly every system design round and many LLD rounds (ticket booking, wallets) ask about them. C3c3 waits for the Siege.
- Model choices: isolation is checked by walking every order of the steps, as in the caching races, so "can the seat be sold twice?" is an exhaustive answer for two transactions. Serializable is modelled with locks because that is exact and small; PostgreSQL detects conflicts instead, and the caption says so.
- The LSM model merges whole levels. Real engines merge smaller pieces, so the figures are for comparing designs and not for sizing a product. The lesson puts ids in order of time first, because that removes the problem without a new database.
- The table of store types is a judgement and not computed. Its caption calls it a tendency.
- Alternatives: C14c2; H10 consensus (its Raft simulator does not exist yet); H9 API design next.

## 2026-12-29 - E9a (API Forge deck, lessons and backdrop) ahead of C14c2
- What: split E9 into E9a to E9d and did E9a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. API design had no cards, lessons or models of its own, and nearly every system design round has an API step. Idempotency keys, paging and rate limits are also asked on their own. C3c3 waits for the Siege.
- Model choices: idempotency is checked by walking every order of up to three tries and one crash, as in the isolation and caching checkers. The payment company is assumed to charge once per key; the lesson says what is left to do if it does not.
- A signed token is modelled as a cached answer with a fixed lifetime. Sessions kept by a gateway and tokens then follow one formula, and the lesson can ask the question that decides: how long may a locked account go on?
- Sessions are recommended for a single application. Many courses present tokens as the default; the lesson gives the reason for each side.
- Alternatives: C14c2; H10 consensus (its Raft simulator does not exist yet); E5b.

## 2026-12-30 - E3a (Load Balancer Junction deck, lessons and backdrop) ahead of C14c2
- What: split E3 into E3a to E3d and did E3a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Load balancing, health checks and autoscaling had no cards or lessons, and nearly every system design round has a balancer in the drawing. The balancer and autoscaler models were already tested. C3c3 waits for the Siege.
- Order: the H3 lessons come first in the list of system lessons, before caching, as in the curriculum.
- Model choices: the lesson on algorithms shows a group of old and new servers first, because that is where round robin visibly fails; with equal servers that handle many requests at once, the rules differ much less, and the caption says so. Refused requests in the autoscaling lesson are not sent again, which is the kindest case.
- The table of what each health check notices is a judgement and not computed. Its caption says so. Shallow checks are recommended for taking servers out; deep ones are presented with the case in which they are right.
- Alternatives: C14c2; H10 consensus (needs the Raft simulator first, more than one run); H1 requirements and estimation (Fermi Forge covers part of it).

## 2026-12-30 - E10a (Consensus Citadel deck, lessons, Raft checker and backdrop) ahead of C14c2
- What: split E10 into E10a to E10e and did E10a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Consensus, clocks and unique ids had no cards, lessons or models, and Senior and Staff rounds ask about them. C3c3 waits for the Siege.
- Raft checker before the playable simulator: the lesson needs runs that are proven shortest, and E10b can reuse the rules. Three nodes are enough to show the problem with entries of earlier terms, which is usually drawn with five.
- Model choices: a whole log is copied in one step, so late messages are not covered; the caption says that it is a check and not a proof. Pause lengths in the election lesson are an assumption, labelled as one.
- UUIDv7 is recommended when 128 bits are fine; the lesson gives the case for each other kind, and says that the id shows when it was made.
- Alternatives: C14c2; H2 networking; H12 observability and security (both still without content).

## 2026-12-31 - E2a (Network Heights deck, lessons and backdrop) ahead of C14c2
- What: split E2 into E2a to E2d and did E2a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Networking had no district of its own, and "WebSocket or polling" and "what does the CDN keep" come up in most system design rounds. C3c3 waits for the Siege.
- Order: the H2 lessons now come first in the list of system lessons, as in the curriculum.
- Recommendations: server-sent events when only the server talks, a WebSocket when both do, polling when a delay of many seconds is fine. HTTP/3 at the edge for mobile users and HTTP/2 inside. The HTTP lesson says that HTTP/3 helps little if the screen waits for the last piece.
- Model choices: losses are independent, which is hard on HTTP/2, and the caption says so. 100,000 connections per server is an assumption, labelled as one. The table of what a CDN may keep is a judgement and says so.
- Alternatives: C14c2; H12 observability and security, H13 platform and big data (both still without content); H1 requirements and estimation (Fermi Forge covers part of it).

## 2026-12-31 - E12a (Observatory and Security Gate deck, lessons and backdrop) ahead of C14c2
- What: split E12 into E12a to E12d and did E12a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. Observability and security had no models, cards or lessons, and "how do you monitor it" and "how do you keep customers apart" are common follow-ups in system design rounds. C3c3 waits for the Siege.
- Recommendations: alarms on the burn rate with three windows (1 h, 6 h, 3 days); fields with many values into logs, not into metric labels; traces chosen at the end of a request if rare failures matter; shared tables with row-level security, and a database per customer only for a few large ones.
- Model choices: "worth a call" means 2 % of the month's budget, labelled as a choice. Bytes per value, line and span and memory per series are assumptions, labelled as such. The leak search has no overlapping requests.
- Alternatives: C14c2; H13 platform and big data (still without content); H1 requirements and estimation (Fermi Forge covers part of it).

## 2027-01-01 - E13a (Platform Port and Big Data Badlands deck, lessons and backdrop) ahead of C14c2
- What: split E13 into E13a to E13d and did E13a instead of C14c2 (four more mock review banks).
- Why: ROUTINE_V2 coverage check. H13 was the last district without any content, and "monolith or microservices", "find drivers near me", "count different users" and "late events" are common in system design rounds. C3c3 waits for the Siege.
- Recommendations: one program with modules first, and a service where a team or a load needs its own way; cells with their neighbours for things that move, the database's spatial index for things that stay; a list of ids for small sets and a HyperLogLog for large ones; an early number that is corrected for a day, and a batch if nobody looks before tomorrow.
- Model choices: changes, calls and visits are independent. The city is flat and seeded. Delays are a mix of two exponentials. The table of what each way to split gives you is a judgement and says so.
- Text search has a tested model and cards but no lesson yet (E13b).
- Alternatives: C14c2; E2b to E12b (second lessons of the other districts); H1 requirements and estimation (Fermi Forge covers part of it).
