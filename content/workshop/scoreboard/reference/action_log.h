#pragma once
#include <string>
#include <vector>

#include "api.h"
#include "match_state.h"

// The scorer's record: every bowler choice and every delivery, in order. It is the source of truth that the match
// state is rebuilt from when a ball is taken back.
class ActionLog {
 public:
  void recordBall(const cricket::Ball& ball) { actions_.push_back(Action{true, ball, {}}); }
  void recordBowler(const std::string& name) { actions_.push_back(Action{false, {}, name}); }

  bool hasBall() const {
    for (const auto& action : actions_) {
      if (action.isBall) return true;
    }
    return false;
  }

  // Drops the last delivery and every action recorded after it (a bowler chosen for the next over).
  void dropLastBall() {
    while (!actions_.empty()) {
      const bool wasBall = actions_.back().isBall;
      actions_.pop_back();
      if (wasBall) return;
    }
  }

  // Replays every action into `state`; the events it returns are discarded on purpose.
  void replay(MatchState& state) const {
    for (const auto& action : actions_) {
      if (action.isBall) {
        state.apply(action.ball);
      } else {
        state.chooseBowler(action.bowler);
      }
    }
  }

 private:
  struct Action {
    bool isBall = false;
    cricket::Ball ball;
    std::string bowler;
  };
  std::vector<Action> actions_;
};
