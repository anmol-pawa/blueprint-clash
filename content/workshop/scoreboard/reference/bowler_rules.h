#pragma once
#include <string>

#include "api_storm1.h"
#include "match_state.h"

// Who may bowl the next over: the fielding side, not the previous over's bowler, within the per-bowler limit.
class BowlerRotation {
 public:
  explicit BowlerRotation(int overs) : maxOvers_((overs + kShareOfOvers - 1) / kShareOfOvers) {}

  cricket::Status check(const MatchState& state, const std::string& name) const {
    const int team = state.lineup().teamOf(name);
    if (team < 0) return cricket::Status::UnknownPlayer;
    if (team == state.inningsIndex()  /* team i bats in innings i */) return cricket::Status::WrongTeam;
    const BowlingFigures& bowling = state.bowling();
    if (bowling.overStarted()) return cricket::Status::OverInProgress;
    if (bowling.previous() == name) return cricket::Status::ConsecutiveOvers;
    if (bowling.completeOvers(name) >= maxOvers_) return cricket::Status::OverLimit;
    return cricket::Status::Ok;
  }

 private:
  static constexpr int kShareOfOvers = 5;  // no bowler bowls more than a fifth of the overs (rounded up)
  int maxOvers_;
};

// Strategy: whether a delivery needs a chosen bowler. The base match does not track bowlers; the storm 1 match does.
class BowlerRequirement {
 public:
  virtual ~BowlerRequirement() = default;
  virtual bool allowsDelivery(const BowlingFigures& bowling) const = 0;
};

class NoBowlerNeeded : public BowlerRequirement {
 public:
  bool allowsDelivery(const BowlingFigures&) const override { return true; }
};

class ChosenBowlerNeeded : public BowlerRequirement {
 public:
  bool allowsDelivery(const BowlingFigures& bowling) const override { return !bowling.current().empty(); }
};
