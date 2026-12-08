#pragma once
#include <string>
#include <vector>

#include "api_storm1.h"
#include "bowling_figures.h"
#include "delivery_rules.h"
#include "innings.h"
#include "lineup.h"

// The whole match as a fold over its actions: start, choose a bowler, bowl. apply() returns the events a delivery
// caused instead of sending them, so the same code can replay history silently.
class MatchState {
 public:
  MatchState(const Lineup& lineup, int overs) : lineup_(lineup), maxBalls_(overs * cricket::kBallsPerOver) {
    innings_.emplace_back(lineup_.order(0));
  }

  std::vector<cricket::Event> apply(const cricket::Ball& ball) {
    std::vector<cricket::Event> events;
    const std::string facing = current().striker();
    innings_.back().apply(ball);
    bowling_.record(ball);
    events.push_back(snapshot(cricket::EventKind::Ball, facing));
    if (ball.wicket) events.push_back(snapshot(cricket::EventKind::Wicket, facing));
    if (DeliveryRules::isLegal(ball) && current().completesOver()) {
      events.push_back(snapshot(cricket::EventKind::OverEnd, ""));
      bowling_.endOver();
    }
    if (inningsComplete()) closeInnings(events);
    return events;
  }

  void chooseBowler(const std::string& name) { bowling_.choose(name); }

  bool finished() const { return finished_; }
  int inningsIndex() const { return static_cast<int>(innings_.size()) - 1; }
  const Innings& current() const { return innings_.back(); }
  const BowlingFigures& bowling() const { return bowling_; }
  const Lineup& lineup() const { return lineup_; }

  cricket::Score score(int innings) const {
    if (innings < 0 || innings >= static_cast<int>(innings_.size())) return {};
    return innings_[innings].score();
  }

  cricket::BatterCard batter(const std::string& name) const {
    for (const auto& innings : innings_) {
      if (innings.hasBatted(name)) return innings.card(name);
    }
    return {};
  }

  cricket::Event snapshot(cricket::EventKind kind, const std::string& batter) const {
    const cricket::Score& s = current().score();
    return cricket::Event{kind, inningsIndex(), s.runs, s.wickets, s.balls, batter};
  }

 private:
  bool inningsComplete() const {
    const cricket::Score& s = current().score();
    const bool chased = inningsIndex() == 1 && s.runs > innings_[0].score().runs;
    return current().allOut() || s.balls >= maxBalls_ || chased;
  }

  void closeInnings(std::vector<cricket::Event>& events) {
    events.push_back(snapshot(cricket::EventKind::InningsEnd, ""));
    bowling_.endInnings();
    if (inningsIndex() == 0) {
      innings_.emplace_back(lineup_.order(1));
      return;
    }
    finished_ = true;
    events.push_back(snapshot(cricket::EventKind::MatchEnd, ""));
  }

  const Lineup& lineup_;
  int maxBalls_;
  std::vector<Innings> innings_;
  BowlingFigures bowling_;
  bool finished_ = false;
};

// How a finished match is worded: the chasing side wins by the wickets it had in hand, the other side by runs.
class MatchResult {
 public:
  static cricket::Result of(const MatchState& state) {
    if (!state.finished()) return {};
    const int first = state.score(0).runs;
    const cricket::Score second = state.score(1);
    if (second.runs > first) return {cricket::Outcome::SecondTeamWon, state.lineup().size(1) - 1 - second.wickets};
    if (second.runs == first) return {cricket::Outcome::Tie, 0};
    return {cricket::Outcome::FirstTeamWon, first - second.runs};
  }
};
