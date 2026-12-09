# Editorial: Circuit breaker library

## Requirements
Functional: `acquire()` returns a `Permit` (`allowed`, `ticket`, `retryAfter`); the caller reports the call with `onSuccess(ticket)` or `onFailure(ticket)`; `state()` reads the state. Closed lets everything through and opens when a run of consecutive failures reaches `failureThreshold`; a success ends the run. Open refuses with the exact ticks left and becomes half-open at `opened + openTicks` by time alone. Half-open lets `halfOpenTrials` probes through, closes when all succeed and reopens at once, for a full period from the failure, when one fails. Hidden until asked: the lazy, clock-driven move to half-open; the trial cap and `kUnknown`; and the ticket rule, which ignores late, unknown and repeated reports and never reuses a number. Non-goals: thread safety, trial timeouts, error classification, fallbacks, shared state across instances (all in the follow-ups).

**Change Storm 1, a failure rate:** `makeRateBreaker` opens on the share of failures among the last `windowCalls` outcomes of the closed period, once at least `minimumCalls` are in the window. Revealable by asking whether consecutive failures are the only trigger.

**Change Storm 2, growing open periods:** `makeBackoffBreaker` doubles the open period each time a trial fails, capped, and forgets the history on close. Revealable by asking whether the breaker should probe at the same interval forever.

## Reference design
- `BreakerPhase` is the State: `ClosedPhase`, `OpenPhase` and `HalfOpenPhase` each answer `admit(now)` and `onOutcome(failed)`. A phase never switches itself; it returns `Transition::Stay`, `Trip` or `Close`, and the context performs it. Only `OpenPhase` expires with time.
- `BreakerImpl` is the context: it reads the clock once per call, calls `settle(now)` (an expired open phase becomes half-open), turns admissions into tickets and applies transitions. `state()` is `const` and derives HalfOpen from the clock without changing anything.
- `TicketBook` issues numbers from a counter that never restarts, redeems each ticket once, and `voidAll()` on every transition. That one call is the whole late-report rule: a report from an earlier period finds nothing to redeem. Memory is bounded by the calls in flight in the current period.
- `TripPolicy` (Strategy) answers "should a closed breaker open?" from the outcomes it is given, and `reset()` is called on entering Closed. `ConsecutiveFailures` is the base policy.
- `OpenDuration` (Strategy) answers "how long does this opening last?" and is reset on close. `FixedOpenDuration` is the base one.

**Storm 1 in the reference:** one new class, `FailureRateWindow` (a deque of the last N outcomes, a failure counter and an integer percentage test), and one factory. The context, the phases and the tickets are untouched.

**Storm 2 in the reference:** one new class, `DoublingOpenDuration` (returns the current period, then doubles it without overflowing past the cap), and one factory. `retryAfter` and the half-open time both come from the one `until` the open phase holds, so they cannot disagree.

## Alternatives
- **One class with an enum and a switch in every method** is the usual first answer and is fine for three states. It passes the base phase; each storm then adds fields and branches to the same class, and the reset rules (run, window, period) end up scattered across transition code. The State version costs four small classes and puts each state's rules in one place. In an interview either is acceptable if the transitions are correct; say why you chose.
- **A transition table** (state × event → state) is compact and easy to draw, but the events carry data (the clock, the trial count) and guards, so the table needs guard functions and ends up as code anyway.
- **Generation counters instead of voiding tickets:** stamp each ticket with the period it came from and compare on report. Equivalent, but outstanding tickets must then be stored or the repeated-report rule cannot be checked; voiding the set gives both rules in one structure.
- **No tickets at all** (`onSuccess()` with no argument) is what many libraries do. It is simpler for callers and gets the late-report rule wrong: a slow call from before the trip can close a half-open breaker. Libraries that skip tickets usually live with it or count in-flight calls instead.
- **A timer that flips Open to HalfOpen** needs a thread or a scheduler per breaker and makes tests depend on real time. Deriving the state from the clock on read is deterministic and free.
- **Time-based rate windows** (failures in the last 60 s) instead of count-based ones behave better at low traffic and need buckets per second; slot in as another `TripPolicy`.

## Trade-offs
Tickets make the API slightly heavier (the caller must carry a number) and buy correctness for slow calls, which are exactly what a failing dependency produces. Lazy transitions make every operation O(1) and the breaker deterministic, at the cost of `state()` and `acquire()` both having to know about expiry. Consecutive failures react fast and need no memory, but at high volume a large failure rate rarely shows up as a long run; the rate policy fixes that and needs a minimum number of calls, without which a quiet service flaps. More half-open trials give more confidence and put more load on a sick dependency. Doubling open periods cut probe load during long outages and slow recovery detection after them; the cap bounds that cost.

## What breaks at 10x
At 10x the instances, every instance discovers the outage on its own and every instance probes: 10x the trial load on the sick dependency at the same moment. Add jitter to open periods so probes spread out, and consider per-host outlier ejection in the load balancer. At 10x the call rate the single mutex you would add for threads becomes contended; the critical section is tiny, so shard by dependency, not inside one breaker. At 10x the dependencies, one breaker per dependency (and per host or per endpoint for big ones) in a registry keyed by name, with configuration per entry. At 10x the latency of the dependency, the problem shifts from failures to slow calls: add a slow-call rate as another `TripPolicy`, and give trials deadlines so a hung probe cannot wedge the breaker.

## Level signals
- **SDE2:** the three states with correct transitions; consecutive-failure counting with a reset on success; an injected clock; `retryAfter` while open.
- **Senior:** asks what happens to late and repeated reports before coding and has an answer (tickets voided on transition); derives half-open from the clock instead of a timer; caps the trials; resets counters on close; separates the trip rule and the open duration so both storms are new classes; names the hung-trial problem and the locking scope.
- **Staff:** discusses consecutive vs rate vs slow-call triggers with numbers; local vs shared breaker state across a fleet, probe storms and jitter; how breakers, retries, budgets, timeouts and load shedding combine; ramped recovery after closing.
