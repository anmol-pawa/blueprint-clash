#pragma once
#include <memory>
#include <string>
#include <utility>

#include "action_log.h"
#include "bowler_rules.h"
#include "event_hub.h"
#include "lineup.h"
#include "match_readout.h"
#include "match_state.h"

// The write side of the facade: checks each call in the documented order, records it, applies it and publishes the
// events. No cricket arithmetic of its own.
class MatchImpl : public MatchReadout {
 public:
  MatchImpl(int overs, std::unique_ptr<BowlerRequirement> requirement)
      : overs_(overs), requirement_(std::move(requirement)), rotation_(overs) {}

  cricket::Status addPlayer(int team, const std::string& name) override {
    if (state_) return cricket::Status::AlreadyStarted;
    if (team < 0 || team >= Lineup::kTeams || !isValidName(name)) return cricket::Status::InvalidInput;
    if (lineup_.contains(name)) return cricket::Status::DuplicatePlayer;
    if (lineup_.isFull(team)) return cricket::Status::TeamFull;
    lineup_.add(team, name);
    return cricket::Status::Ok;
  }

  cricket::Status start() override {
    if (state_) return cricket::Status::AlreadyStarted;
    if (lineup_.size(0) < cricket::kMinPlayers || lineup_.size(1) < cricket::kMinPlayers) return cricket::Status::InvalidInput;
    state_ = freshState();
    return cricket::Status::Ok;
  }

  cricket::Status bowl(const cricket::Ball& ball) override {
    if (!state_) return cricket::Status::NotStarted;
    if (state_->finished()) return cricket::Status::MatchOver;
    if (!DeliveryRules::isValid(ball)) return cricket::Status::InvalidInput;
    if (!requirement_->allowsDelivery(state_->bowling())) return cricket::Status::NoBowler;
    log_.recordBall(ball);
    hub_.publish(state_->apply(ball));
    return cricket::Status::Ok;
  }

  cricket::Status setBowler(const std::string& name) override {
    if (!state_) return cricket::Status::NotStarted;
    if (state_->finished()) return cricket::Status::MatchOver;
    const cricket::Status verdict = rotation_.check(*state_, name);
    if (verdict != cricket::Status::Ok) return verdict;
    log_.recordBowler(name);
    state_->chooseBowler(name);
    return cricket::Status::Ok;
  }

  // Rebuilds the state from the log without the last ball; only the Undo event is published.
  cricket::Status undoLastBall() override {
    if (!state_) return cricket::Status::NotStarted;
    if (!log_.hasBall()) return cricket::Status::NothingToUndo;
    log_.dropLastBall();
    state_ = freshState();
    log_.replay(*state_);
    hub_.publish({state_->snapshot(cricket::EventKind::Undo, "")});
    return cricket::Status::Ok;
  }

  cricket::Status subscribe(const std::shared_ptr<cricket::ScoreListener>& listener) override { return hub_.subscribe(listener); }
  cricket::Status unsubscribe(const std::shared_ptr<cricket::ScoreListener>& listener) override { return hub_.unsubscribe(listener); }

 protected:
  bool started() const override { return state_ != nullptr; }
  const MatchState& state() const override { return *state_; }

 private:
  static constexpr std::size_t kMaxNameLength = 32;
  static bool isValidName(const std::string& name) { return !name.empty() && name.size() <= kMaxNameLength; }
  std::unique_ptr<MatchState> freshState() const { return std::make_unique<MatchState>(lineup_, overs_); }

  int overs_;
  std::unique_ptr<BowlerRequirement> requirement_;
  BowlerRotation rotation_;
  Lineup lineup_;
  std::unique_ptr<MatchState> state_;
  ActionLog log_;
  EventHub hub_;
};
