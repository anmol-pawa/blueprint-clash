#pragma once
#include <string>

#include "api_storm2.h"
#include "match_state.h"

// The read side of the facade: every query answers from the current MatchState (or zeros before the start).
class MatchReadout : public cricket::CorrectableMatch {
 public:
  ~MatchReadout() override = default;
  cricket::Score score(int innings) const override { return started() ? state().score(innings) : cricket::Score{}; }
  cricket::BatterCard batter(const std::string& name) const override { return started() ? state().batter(name) : cricket::BatterCard{}; }
  cricket::BowlerCard bowler(const std::string& name) const override { return started() ? state().bowling().card(name) : cricket::BowlerCard{}; }
  cricket::Result result() const override { return started() ? MatchResult::of(state()) : cricket::Result{}; }
  std::string striker() const override { return inPlay() ? state().current().striker() : std::string(); }
  std::string nonStriker() const override { return inPlay() ? state().current().nonStriker() : std::string(); }

 protected:
  virtual bool started() const = 0;
  virtual const MatchState& state() const = 0;  // only called once started() is true
  bool inPlay() const { return started() && !state().finished(); }
};
