# Cricket scoreboard

A broadcaster wants the engine behind its live cricket scoreboard. A scorer at the ground records every delivery as it happens; the engine keeps the score, the batters' cards and who is on strike, decides when an innings and the match are over, and **tells everybody who is watching** (the TV graphic, the website ticker, the commentary feed) what just happened. There is no screen and no network here: the tests call one interface and subscribe their own listeners.

What you know so far:

- Two teams; each player bats in the order they were added. A limited number of overs per innings.
- The scorer records one delivery at a time: how many runs, whether it was a wide, a no-ball, byes or leg byes, and whether the batter is out.
- The scoreboard shows runs, wickets, balls and extras, each batter's runs and balls faced, and who is on strike.
- Screens subscribe to updates and must be told about every ball, wicket, over, innings and the result.

Your task: design and implement it behind `cricket::Match` in `api.h`. Ask the interviewer before you write anything: "which deliveries count as a ball, and for whom?", "when do the batters change ends?", "where does a new batter come in?", "when is an innings over and how is the result worded?" and "what exactly does a listener receive, and in what order?" are where first drafts go wrong. Expect two follow-up requests once you are done: bowlers with their figures and rules, and the umpires overturning a decision so the scorer must take a ball back. The second is much easier if the score is something you can rebuild from what the scorer recorded.
