import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "scoreboard",
  questions: [
    {
      id: "sb-single-sixth",
      prompt: "The batters run a single off the last ball of the over. Who faces the first ball of the next over?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "innings.h", pattern: "if \\(DeliveryRules::crossed\\(ball\\)\\) std::swap\\(striker_, nonStriker_\\);\\s*if \\(DeliveryRules::isLegal\\(ball\\) && completesOver\\(\\)\\) std::swap\\(striker_, nonStriker_\\);" },
      ],
      options: [
        { grade: "strong", text: "The same batter: one swap for the run and one for the end of the over. No special case.", detail: "The single takes the striker to the other end. Then the over ends, and the next one is bowled from that other end, so they face again. In the code these are two separate lines: swap if the runs are odd, swap if this legal ball completes the over. Each is one rule of the game, and together they cancel out. Somebody who writes 'at the end of the over, the other batter faces' gets this case wrong, and it happens often, because batters like to keep the strike this way. One more trap: a wide as the last delivery does not end the over, so only the first swap may happen. That is why the second line also asks if the ball was legal.", why: "Right, and shows why two simple rules are better than one clever condition." },
        { grade: "ok", text: "The batter who hit it, because they've run to the other end and the next over starts from there.", why: "Correct cricket. It doesn't show how the code gets it right, or what happens with a wide." },
        { grade: "weak", text: "The other batter, since the strike always changes at the end of an over, whatever happened before.", why: "That holds if the last ball had even runs. With a single, the two changes cancel out." },
        { grade: "weak", text: "I'd add an `if` for an odd number of runs on the sixth ball, and in that case leave both where they are.", why: "The result is right, but it is a special case for something that two simple rules already give." },
      ],
    },
    {
      id: "sb-late-screen",
      prompt: "A screen connects in the tenth over. What does it show, and when?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "event_hub.h", pattern: "listeners_\\.push_back\\(listener\\);\\s*return cricket::Status::Ok;" },
        { file: "match_state.h", pattern: "return cricket::Event\\{kind, inningsIndex\\(\\), s\\.runs, s\\.wickets, s\\.balls, batter\\};" },
      ],
      options: [
        { grade: "strong", text: "Nothing until the next ball, then the full score. So it should ask for the score on joining.", detail: "`subscribe` only adds the screen to the list. The next delivery then tells it the runs, wickets and balls of the innings so far, not just the change. That is a good choice: a screen that missed something is right again one ball later. If events said 'plus four', it would be wrong for the rest of the match. For the time until the next ball, the screen calls `score`, `striker` and the other queries itself. Everything runs in one thread, so nothing can happen between the two calls. With a network in between I would subscribe first, then fetch the score, and drop events that are older than it. That needs a number on each event.", why: "Describes the exact behaviour, sees the value of totals in events, and has a simple way to close the gap." },
        { grade: "ok", text: "It gets the next event and can show the right score from there, because each event contains the totals.", why: "True and important. But between two overs, the screen is empty for a minute, and the queries would fill it." },
        { grade: "weak", text: "The match sends it all the events from the start, so that the screen can catch up with the others.", why: "`subscribe` doesn't replay anything. It would also make the ticker announce old wickets as news." },
        { grade: "weak", text: "It starts from zero, and so it's wrong for the rest of the match. Screens have to connect before the start.", why: "It would be so if events carried only the changes. Here they carry the totals." },
      ],
    },
    {
      id: "sb-fifty",
      prompt: "The screens should celebrate when a batter reaches fifty. Where do you add that, and what is the trap?",
      dimension: "extensibility",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "match_state.h", pattern: "events\\.push_back\\(snapshot\\(cricket::EventKind::Ball, facing\\)\\);" },
        { file: "match_state.h", pattern: "if \\(ball\\.wicket\\) events\\.push_back\\(snapshot\\(cricket::EventKind::Wicket, facing\\)\\);" },
      ],
      options: [
        { grade: "strong", text: "In `MatchState::apply`, as a new event. Compare before and after the ball: from 47, a four goes to 51 and never hits 50.", detail: "`apply` knows the batter and the ball, and it already returns the list of events. So I read the batter's runs before the ball and after it, and add a `Fifty` event if they went from below 50 to 50 or more. A test for exactly 50 misses most of them. Undo needs no extra code: the replay throws its events away, and if the four was taken back and hit again, the screens hear of it again, which is right. I would also write down where it comes in the order, for instance after `Ball`, as the order is part of the contract. And existing screens must ignore kinds that they do not know. I would check that before the release.", why: "Right place, right condition, and it also thought about undo and the order of events." },
        { grade: "ok", text: "A new event kind, which is sent right after the ball when the batter's runs have passed fifty.", why: "The right shape. 'Have passed' is true for every later ball as well, so it has to be the change that counts." },
        { grade: "weak", text: "Each screen can do that on its own. It gets every ball and just has to wait until the runs are fifty.", why: "The runs in the event belong to the team, not the batter. And each screen would need its own copy of the rule." },
        { grade: "weak", text: "In `bowl`, right after the publish: if the batter's card says 50, send one more event to all screens.", why: "It misses a jump from 47 to 51. And `bowl` should stay free of cricket rules." },
      ],
    },
    {
      id: "sb-nested-ball",
      prompt: "A simulator subscribes to the match and bowls the next ball from inside `onEvent`. What do the other listeners see?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "match_impl.h", pattern: "log_\\.recordBall\\(ball\\);\\s*hub_\\.publish\\(state_->apply\\(ball\\)\\);" },
        { file: "event_hub.h", pattern: "for \\(const auto& event : events\\) \\{\\s*for \\(const auto& weak : targets\\)" },
      ],
      options: [
        { grade: "strong", text: "Ball two before ball one. I'd put the events in a queue that the outer call empties.", detail: "The simulator is called first, while the hub is still sending ball one. Its `bowl` runs to the end, including its own publish, so the second listener hears of ball two, and only then the outer loop comes back with ball one. The state and the log are fine, as both were updated before publishing. But a ticker shows an older score last. I would give the hub a queue: `publish` adds its events, and if a publish is already running, it returns, and the outer one sends them afterwards. Then everybody gets every event in order. The cost: when the inner `bowl` returns, its events have not been sent yet, and that should be in the contract. Refusing the call is the other option, if nobody needs it.", why: "Predicts the exact symptom, explains it by the call stack, and keeps the promised order with a small change." },
        { grade: "ok", text: "The second ball is handled inside the first one, so the events get mixed up. I'd forbid calls from a listener.", why: "Right about the danger, and forbidding is a fair choice. But nothing enforces it yet, and no status exists for it." },
        { grade: "weak", text: "They see both balls in the right order, because the hub works with a copy of the list of listeners.", why: "The copy protects the loop when the list changes. It has no influence on the order of nested events." },
        { grade: "weak", text: "It ends in a deadlock, as the match is still busy with the first ball when the second call comes in.", why: "There is no lock here. It is a simple nested call in one thread, and it goes through." },
      ],
    },
    {
      id: "sb-closed-screen",
      prompt: "While a wicket is being announced, one screen unsubscribes another one. Does the other screen still get the news?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "event_hub.h", pattern: "const auto targets = listeners_;" },
        { file: "event_hub.h", pattern: "if \\(auto listener = weak\\.lock\\(\\)\\) listener->onEvent\\(event\\);" },
      ],
      options: [
        { grade: "strong", text: "Yes, all of this ball's events, as we loop over a copy. But a destroyed one is skipped.", detail: "`publish` copies the list once and then sends all events of the delivery to that copy. So the screen hears both the ball and the wicket after it has been unsubscribed. The copy is there for a good reason: erasing from a vector during a loop over it makes the iterators invalid, and that can crash. The list holds weak pointers, so a screen that no longer exists is skipped safely, even in the middle. The leftover is a surprise: 'I have unsubscribed, and I am still called'. For a scoreboard I would accept that and write it down. If a caller needs more, the hub can check before each call whether the listener is still on the real list, which costs a search per call.", why: "Separates unsubscribed from destroyed, and knows what the copy buys and what it costs." },
        { grade: "ok", text: "Yes, this one time, because the hub goes through a copy of the list so that changes don't break the loop.", why: "Right, with the reason. It leaves out what happens if the screen is not only removed but gone." },
        { grade: "weak", text: "No. Once `unsubscribe` has returned, a listener is never called again. That's what the method is for.", why: "A reasonable wish, but the copy still contains the listener, so it is called." },
        { grade: "weak", text: "It can crash, because the list gets shorter while the loop is still running over its elements.", why: "That is exactly what the copy prevents. The loop never runs over the list that changes." },
      ],
    },
    {
      id: "sb-rain",
      prompt: "It rains in the eighth over, and the umpires cut the match from 20 to 15 overs. What do you change?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "match_impl.h", pattern: "std::make_unique<MatchState>\\(lineup_, overs_\\)" },
        { file: "action_log.h", pattern: "bool isBall = false;" },
        { file: "bowler_rules.h", pattern: "maxOvers_\\(\\(overs \\+ kShareOfOvers - 1\\) / kShareOfOvers\\)" },
      ],
      options: [
        { grade: "strong", text: "The cut goes into the log as an action, like a ball. If I only changed `overs_`, an undo would replay with the wrong limit.", detail: "The state is rebuilt from the log at each undo, so everything that changes it has to be in the log. A cut that is only a new value for `overs_` would also count for the balls before it. So I add a third kind of action, and the yes-or-no field for 'is a ball' becomes a real type. The limit then lives in the state, and the check whether the innings is over reads it there. The limit per bowler depends on the overs too, 4 before and 3 after, and it sits in another object. That is easy to forget. Two questions for the umpires: may a bowler who already has 4 keep them? And what is the new target, if the second innings gets cut? Such targets come from an official calculation, so I would take the number as input.", why: "Sees that the log must hold every cause, and follows the number to all places that use it." },
        { grade: "ok", text: "A `setOvers` method that changes the limit in the state, and the check at the end of an innings uses it.", why: "Works until the first undo. Then the state is built again from the log, and the log knows nothing of the rain." },
        { grade: "weak", text: "I'd start a new match with 15 overs and bowl the balls so far again, and then the rest works as before.", why: "The idea of a replay is good, but each screen would have to change to the new match object, and hear all of it again." },
        { grade: "weak", text: "`overs_` is a member of the match, so I'd make it changeable and set it to 15. The rest follows from that.", why: "The running state has its own copy of the limit, so nothing happens until an undo, and then it's wrong." },
      ],
    },
    {
      id: "sb-undo-oracle",
      prompt: "Your undo test plays a match, undoes the last ball, and compares with a new match without that ball. Undo is built by a replay. Isn't that circular?",
      dimension: "testing",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "match_impl.h", pattern: "log_\\.dropLastBall\\(\\);\\s*state_ = freshState\\(\\);\\s*log_\\.replay\\(\\*state_\\);" },
        { file: "action_log.h", pattern: "the events it returns are discarded on purpose" },
      ],
      options: [
        { grade: "strong", text: "Partly. Better: note all that's visible before each ball, and compare after each undo.", detail: "A new match with one ball less is almost exactly what the code does, so a mistake in the replay could be in both. My notes are taken from the live match, before anybody thinks of an undo: scores, all batters and bowlers, who is on strike, the result. I play random matches, with wickets, wides and changes of innings, and then undo all the way to the start and compare at each step. That also goes back over the end of an over, of an innings and of the match, which is where such code breaks. It does not prove that the score was right in the first place, so the rules have their own tests with numbers worked out by hand. And one more test makes sure that the screens hear only the `Undo` event.", why: "Takes the objection seriously, and replaces the test with one that doesn't copy the implementation." },
        { grade: "ok", text: "A bit, but it still finds mistakes in dropping the ball, and the rules themselves are tested elsewhere.", why: "A fair defence. It admits the weak spot and leaves it, although a better comparison is easy to get." },
        { grade: "weak", text: "No. Both ways lead to the same state, and if the two are equal, then the undo must be correct.", why: "If both go through the same broken code, they are equal and wrong." },
        { grade: "weak", text: "I'd check the private log and the state after the undo, because there I can see that the ball is gone.", why: "This ties the test to the inside. Any other way to build an undo would fail it, though the result is the same." },
      ],
    },
    {
      id: "sb-wrong-winner",
      prompt: "TV showed the winner, then the umpires took the last wicket back. The TV partner now demands: 'Send the end of the match one minute later.' Your answer?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "match_state.h", pattern: "finished_ = true;\\s*events\\.push_back\\(snapshot\\(cricket::EventKind::MatchEnd, \"\"\\)\\);" },
        { file: "match_impl.h", pattern: "hub_\\.publish\\(\\{state_->snapshot\\(cricket::EventKind::Undo, \"\"\\)\\}\\);" },
      ],
      options: [
        { grade: "strong", text: "Not a delay for all. I'd offer a second event, 'result confirmed', sent by the scorer, and check that they handle `Undo`.", detail: "A minute is a guess: a review may take longer, and every other viewer would wait for nothing. What the partner really needs is to know when a result is final, and our `MatchEnd` never said that. It only means that the last ball has been counted. So I would offer a new event that the scorer triggers once the umpires agree, and describe `MatchEnd` as provisional. The partner can wait for the new event, and the ticker can stay fast. They also got an `Undo` from us that evening. I would ask in a friendly way what their graphic did with it, as wickets in the middle of a match get taken back as well. Until the new event is there, they can hold the winner's graphic back on their side. And I would say that our description was unclear, because it was.", why: "Solves the partner's problem without hurting the others, and looks at their handling of a correction too." },
        { grade: "ok", text: "I'd suggest that they wait a minute on their side, so that the other customers still get the result at once.", why: "Protects the others and works today. But a minute stays a guess, and the partner leaves with all of the work." },
        { grade: "weak", text: "Fine, I'd add a delay of one minute for `MatchEnd`. It's a small change, and the partner is important.", why: "Everybody gets the result late, and a review of two minutes gives the same wrong graphic again." },
        { grade: "red-flag", text: "We did send them an `Undo` seconds later, so it was their mistake. There's nothing to change for us.", why: "The event was there, but so was a `MatchEnd` that wasn't final. Being right doesn't keep the partner." },
      ],
    },
  ],
};
