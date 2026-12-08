# Editorial: Cricket scoreboard

## Requirements
Functional: add players to two teams; start the match; record deliveries one at a time; read each innings' score, every batter's card, who is on strike and the result; let screens subscribe to the updates. Then bowlers with their figures and rules, and then taking the last ball back.

Hidden in the brief and revealed by good questions: how each kind of delivery counts for the team, the batter, the over and the balls faced (a no-ball is faced but not legal, a wide is neither); that the batters cross on odd runs but not on the penalty run, and change ends after every over; that the new batter comes in at the end of the batter who is out; the three ways an innings ends (all out with one batter left, overs used, target passed) and how the result and its margin are worded; the exact order and content of the events, and that the match must not keep a listener alive; the limits and the order of the statuses.

**Change Storm 1, bowlers:** each over needs a bowler from the fielding side chosen before its first delivery; no two overs in a row, no more than a fifth of the overs (rounded up); figures with runs conceded (byes are not the bowler's) and maidens (complete overs only).

**Change Storm 2, undo:** take back the last ball, repeatedly, across innings and after the match ended, as if it had never been bowled, forgetting bowler choices made after it; listeners hear one Undo event and nothing else.

## Reference design
`MatchImpl` is the facade and does no arithmetic: it checks each call in the documented order, records it, applies it and publishes what happened. `DeliveryRules` is a set of small pure predicates (legal, faced, team runs, batter runs, extras, bowler runs, crossed), so every number on the card comes from one place. `Lineup` owns the teams. `Innings` applies a delivery to one innings: score, batter cards, ends and the next batter in. `MatchState` folds deliveries into the match: it decides when an innings ends, moves to the second innings, works out the result, and **returns** the events a delivery caused. `EventHub` is the Observer subject; it holds `weak_ptr`s, sends each event to every listener in order and skips the ones whose owners have gone. `MatchReadout` answers the queries from the current state, which keeps both halves of the facade small.

Storm 1 added `BowlingFigures` (current and previous bowler, figures, maidens), `BowlerRotation` (who may bowl next) and a two-class `BowlerRequirement` Strategy, so the base match and the bowling match differ by one object passed to the constructor. `Innings`, the events and the hub were not edited. Storm 2 added `ActionLog`: every bowler choice and delivery in order. Undo drops the last ball and everything after it, builds a fresh `MatchState` and replays the rest; because the state returns events instead of sending them, the replay is silent and only the Undo event is published.

## Alternatives
- **The match calls the screens directly.** Fewer classes, but every new screen edits the match, and the match now depends on display code. Observer costs one interface and a written-down event order.
- **Listeners as `shared_ptr` or raw pointers.** `shared_ptr` keeps closed screens alive and talking; raw pointers dangle unless every caller unsubscribes on time. `weak_ptr` matches the real ownership.
- **Undo with inverse commands.** Each delivery would need an exact inverse: the run total, the batter's card, the ends (twice, for crossing and for the over), the new batter, the bowler's over, the maiden, the innings change. Every one is a chance to drift. Replay has one code path.
- **Undo with snapshots (Memento).** Correct and O(1) per undo, at the price of a copy of the state per ball. A fine choice when replay is too slow, for example a long Test match on a small device; here the log is a few hundred entries.
- **One big `switch (ball.extra)` in the match.** Natural for a first draft, but the bowler's runs, the batter's runs, the balls faced and the over all need their own case lists, and they end up in four places.

## Trade-offs
- **Events returned, then published.** Makes silent replay and testing easy; the facade must remember to publish, and the hub sees a whole delivery at once, which is what the event-by-event order needs.
- **Fixed event order.** Screens can rely on 'Ball before Wicket before OverEnd', and each event carries the score after the delivery. The cost is that the order is part of the contract and every change to it is a breaking change.
- **Synchronous listeners.** Simple and deterministic, but a slow screen slows the scorer. A queue per subscriber fixes that and introduces lag and ordering questions.
- **Replay on undo.** O(balls) per undo, correct by construction. A long match with frequent corrections would want snapshots every over and replay from the last one.
- **Derived maidens and over limits.** Kept as counts in `BowlingFigures` and rebuilt with everything else on undo, so they never need correcting by hand.

## What breaks at 10x
- **Many screens:** synchronous calls to thousands of listeners make the scorer wait. Publish to a queue or broker and let each screen consume at its own pace, with a sequence number so it can detect gaps.
- **Long matches and many undos:** replay grows with the match. Snapshot the state at each over end and replay from the last snapshot.
- **Many matches:** one `MatchImpl` per match, sharded by match id; the log is the durable record, the state is a cache that can always be rebuilt.
- **Viewers at scale:** fan out through edge servers holding the latest snapshot; late joiners get the snapshot, not the event history; an undo is a correction event with a new snapshot.
- **More formats and dismissals:** run outs, Test matches and rain rules touch `DeliveryRules`, `Innings` and the innings-end check, which is why they are separate.

## Level signals
- **SDE II:** the counting rules right (legal, faced, extras), strike that changes on odd runs and at the over, the new batter at the right end, the three innings endings and a correct result. A listener interface instead of direct calls, with the events in a stated order.
- **Senior:** `weak_ptr` listeners with a reason, events computed separately from sending them, bowler rules as their own object, maidens only for complete overs, and undo that is exact across overs and innings because state is rebuilt from the scorer's record. Tests that check event order and listener lifetime.
- **Staff:** frames replay versus inverse commands versus snapshots with their costs, the event order as a public contract, live fan-out to millions with sequence numbers and snapshots for late joiners, corrections as events, and an authoritative scorer instead of merging two logs, naming what each choice gives up.
