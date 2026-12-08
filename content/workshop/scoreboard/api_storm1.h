#pragma once
// Change Storm 1: bowlers and bowling figures.
#include "api.h"

namespace cricket {

struct BowlerCard {
  int balls = 0;    // legal balls bowled
  int runs = 0;     // runs conceded: runs off the bat, wides (1 + runs) and the no-ball penalty (1). Byes and leg byes are NOT charged.
  int wickets = 0;  // every wicket in this match is the bowler's
  int maidens = 0;  // complete overs (6 legal balls) by this bowler that conceded 0 runs
};

// makeBowlingMatch(oversPerInnings) is a match with everything makeMatch() has, plus bowlers.
//
// setBowler(name) chooses who bowls the current over. CHECK ORDER: NotStarted, MatchOver, UnknownPlayer, WrongTeam (the
// bowler is in the batting team), OverInProgress (the current over has already had a delivery, legal or not),
// ConsecutiveOvers (the same bowler bowled the previous over of this innings), OverLimit (the bowler has already bowled
// maxOversPerBowler complete overs in this innings). Before the over's first delivery the choice can be changed freely.
// maxOversPerBowler is oversPerInnings / 5 rounded UP (a 20-over match: 4; a 6-over match: 2; a 1-over match: 1).
// bowl(ball): NotStarted, MatchOver, InvalidInput, then NoBowler when no bowler has been chosen for the current over.
// A new over and a new innings start with no bowler. bowler(name): zeros for an unknown name or someone who has not bowled.
class BowlingMatch : public Match {
 public:
  virtual Status setBowler(const std::string& name) = 0;
  virtual BowlerCard bowler(const std::string& name) const = 0;
};

std::unique_ptr<BowlingMatch> makeBowlingMatch(int oversPerInnings);

}  // namespace cricket
