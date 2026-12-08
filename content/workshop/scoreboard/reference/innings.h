#pragma once
#include <map>
#include <string>
#include <utility>
#include <vector>

#include "api.h"
#include "delivery_rules.h"

// One team's innings: the score, the batters' cards and who stands at which end. It applies a delivery and nothing
// else: it does not know when the innings or the match ends.
class Innings {
 public:
  explicit Innings(std::vector<std::string> order) : order_(std::move(order)) {
    cards_[order_[0]];
    cards_[order_[1]];
  }

  void apply(const cricket::Ball& ball) {
    score_.runs += DeliveryRules::teamRuns(ball);
    score_.extras += DeliveryRules::extras(ball);
    if (DeliveryRules::isLegal(ball)) ++score_.balls;
    cricket::BatterCard& card = cards_[order_[striker_]];
    card.runs += DeliveryRules::batterRuns(ball);
    if (DeliveryRules::isFaced(ball)) ++card.balls;
    if (ball.wicket) dismissStriker();
    if (DeliveryRules::crossed(ball)) std::swap(striker_, nonStriker_);
    if (DeliveryRules::isLegal(ball) && completesOver()) std::swap(striker_, nonStriker_);
  }

  bool completesOver() const { return score_.balls > 0 && score_.balls % cricket::kBallsPerOver == 0; }
  bool allOut() const { return score_.wickets >= static_cast<int>(order_.size()) - 1; }
  const cricket::Score& score() const { return score_; }
  std::string striker() const { return order_[striker_]; }
  std::string nonStriker() const { return order_[nonStriker_]; }

  bool hasBatted(const std::string& name) const { return cards_.count(name) != 0; }
  cricket::BatterCard card(const std::string& name) const {
    auto it = cards_.find(name);
    return it == cards_.end() ? cricket::BatterCard{} : it->second;
  }

 private:
  // The new batter comes in at the end the striker was dismissed from. All out leaves the last pair as it was.
  void dismissStriker() {
    cards_[order_[striker_]].out = true;
    ++score_.wickets;
    if (nextIn_ < order_.size()) {
      striker_ = nextIn_++;
      cards_[order_[striker_]];
    }
  }

  std::vector<std::string> order_;
  cricket::Score score_;
  std::map<std::string, cricket::BatterCard> cards_;
  std::size_t striker_ = 0;
  std::size_t nonStriker_ = 1;
  std::size_t nextIn_ = 2;
};
