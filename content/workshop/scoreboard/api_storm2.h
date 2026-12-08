#pragma once
// Change Storm 2: the umpires overturn a decision, so the scorer must take back the last ball.
#include "api_storm1.h"

namespace cricket {

// makeCorrectableMatch(oversPerInnings) is a bowling match that can take back its last ball.
//
// undoLastBall(): NotStarted, NothingToUndo (no ball has been bowled in the match). Afterwards EVERYTHING is as if that
// ball had never been bowled: scores, batter and bowler cards, who is on strike, the over and its bowler, an innings or
// match it had ended (undo can reopen a finished match), and the result. A bowler chosen AFTER that ball (for the next
// over) is forgotten too; bowler choices made before it stay. Repeated undos walk further back, across innings.
// Listeners are told exactly one event: Undo, carrying the innings and score that are current after the undo. They are
// NOT told about anything the match does internally to get there.
class CorrectableMatch : public BowlingMatch {
 public:
  virtual Status undoLastBall() = 0;
};

std::unique_ptr<CorrectableMatch> makeCorrectableMatch(int oversPerInnings);

}  // namespace cricket
