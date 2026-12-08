#pragma once
#include <map>
#include <string>

#include "api_storm1.h"
#include "delivery_rules.h"

// Who is bowling the current over, who bowled the last one, and every bowler's figures. Only facts about bowling.
class BowlingFigures {
 public:
  void choose(const std::string& name) { current_ = name; }
  const std::string& current() const { return current_; }
  const std::string& previous() const { return previous_; }
  bool overStarted() const { return deliveriesThisOver_ > 0; }
  int completeOvers(const std::string& name) const {
    auto it = overs_.find(name);
    return it == overs_.end() ? 0 : it->second;
  }

  void record(const cricket::Ball& ball) {
    ++deliveriesThisOver_;
    concededThisOver_ += DeliveryRules::bowlerRuns(ball);
    if (current_.empty()) return;
    cricket::BowlerCard& card = cards_[current_];
    if (DeliveryRules::isLegal(ball)) ++card.balls;
    card.runs += DeliveryRules::bowlerRuns(ball);
    if (ball.wicket) ++card.wickets;
  }

  void endOver() {
    if (!current_.empty()) {
      if (concededThisOver_ == 0) ++cards_[current_].maidens;
      ++overs_[current_];
    }
    previous_ = current_;
    resetOver();
  }

  void endInnings() {
    previous_.clear();
    resetOver();
  }

  cricket::BowlerCard card(const std::string& name) const {
    auto it = cards_.find(name);
    return it == cards_.end() ? cricket::BowlerCard{} : it->second;
  }

 private:
  void resetOver() {
    current_.clear();
    deliveriesThisOver_ = 0;
    concededThisOver_ = 0;
  }

  std::string current_;
  std::string previous_;
  int deliveriesThisOver_ = 0;
  int concededThisOver_ = 0;
  std::map<std::string, int> overs_;
  std::map<std::string, cricket::BowlerCard> cards_;
};
