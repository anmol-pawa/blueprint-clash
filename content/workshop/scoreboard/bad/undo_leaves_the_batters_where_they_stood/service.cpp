#include <algorithm>
#include <array>
#include <map>
#include <memory>
#include <string>
#include <utility>
#include <vector>

#include "api_storm2.h"

// The Laws as they apply to one delivery, as pure functions. Everything that adds up runs, balls or strike asks here.
class DeliveryRules {
 public:
  static constexpr int kMaxRuns = 6;

  static bool isValid(const cricket::Ball& ball) {
    if (ball.runs < 0 || ball.runs > kMaxRuns) return false;
    if (isBye(ball) && ball.runs == 0) return false;
    return !ball.wicket || (ball.extra == cricket::Extra::None && ball.runs == 0);
  }
  static bool isLegal(const cricket::Ball& ball) { return ball.extra != cricket::Extra::Wide && ball.extra != cricket::Extra::NoBall; }
  static bool isFaced(const cricket::Ball& ball) { return ball.extra != cricket::Extra::Wide; }
  static int penalty(const cricket::Ball& ball) { return isLegal(ball) ? 0 : 1; }
  static int teamRuns(const cricket::Ball& ball) { return ball.runs + penalty(ball); }
  static int batterRuns(const cricket::Ball& ball) {
    return ball.extra == cricket::Extra::None || ball.extra == cricket::Extra::NoBall ? ball.runs : 0;
  }
  static int extras(const cricket::Ball& ball) { return teamRuns(ball) - batterRuns(ball); }
  static int bowlerRuns(const cricket::Ball& ball) { return isBye(ball) ? 0 : teamRuns(ball); }
  // The penalty run of a wide or no-ball is not run, so only `runs` decides whether the batters crossed.
  static bool crossed(const cricket::Ball& ball) { return ball.runs % 2 == 1; }

 private:
  static bool isBye(const cricket::Ball& ball) { return ball.extra == cricket::Extra::Bye || ball.extra == cricket::Extra::LegBye; }
};

// The two teams and their batting orders. Frozen once the match starts.
class Lineup {
 public:
  static constexpr int kTeams = 2;

  bool contains(const std::string& name) const { return teamOf(name) >= 0; }

  int teamOf(const std::string& name) const {
    for (int team = 0; team < kTeams; ++team) {
      for (const auto& player : teams_[team]) {
        if (player == name) return team;
      }
    }
    return -1;
  }

  int size(int team) const { return static_cast<int>(teams_[team].size()); }
  bool isFull(int team) const { return size(team) >= cricket::kMaxPlayers; }
  void add(int team, const std::string& name) { teams_[team].push_back(name); }
  const std::vector<std::string>& order(int team) const { return teams_[team]; }

 private:
  std::array<std::vector<std::string>, kTeams> teams_;
};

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

  void keepEnds(const Innings& before) {
    striker_ = before.striker_;
    nonStriker_ = before.nonStriker_;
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
  void keepEnds(const MatchState& before) { innings_.back().keepEnds(before.current()); }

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

// Observer subject. Holds listeners weakly: the match never keeps a listener alive, and a dropped one is skipped.
class EventHub {
 public:
  cricket::Status subscribe(const std::shared_ptr<cricket::ScoreListener>& listener) {
    if (!listener) return cricket::Status::InvalidInput;
    prune();
    if (find(listener) != listeners_.end()) return cricket::Status::AlreadySubscribed;
    listeners_.push_back(listener);
    return cricket::Status::Ok;
  }

  cricket::Status unsubscribe(const std::shared_ptr<cricket::ScoreListener>& listener) {
    auto it = find(listener);
    if (!listener || it == listeners_.end()) return cricket::Status::NotSubscribed;
    listeners_.erase(it);
    return cricket::Status::Ok;
  }

  // Each event reaches every listener before the next one is sent. Iterates a copy, so a listener may unsubscribe.
  void publish(const std::vector<cricket::Event>& events) {
    const auto targets = listeners_;
    for (const auto& event : events) {
      for (const auto& weak : targets) {
        if (auto listener = weak.lock()) listener->onEvent(event);
      }
    }
  }

 private:
  using Entry = std::weak_ptr<cricket::ScoreListener>;

  std::vector<Entry>::iterator find(const std::shared_ptr<cricket::ScoreListener>& listener) {
    return std::find_if(listeners_.begin(), listeners_.end(), [&](const Entry& e) { return e.lock() == listener; });
  }
  void prune() {
    listeners_.erase(std::remove_if(listeners_.begin(), listeners_.end(), [](const Entry& e) { return e.expired(); }), listeners_.end());
  }

  std::vector<Entry> listeners_;
};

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
    auto rebuilt = freshState();
    log_.replay(*rebuilt);
    if (rebuilt->inningsIndex() == state_->inningsIndex()) rebuilt->keepEnds(*state_);
    state_ = std::move(rebuilt);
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

namespace {
constexpr int kMaxOvers = 50;
bool validOvers(int overs) { return overs >= 1 && overs <= kMaxOvers; }
}  // namespace

std::unique_ptr<cricket::Match> cricket::makeMatch(int oversPerInnings) {
  if (!validOvers(oversPerInnings)) return nullptr;
  return std::make_unique<MatchImpl>(oversPerInnings, std::make_unique<NoBowlerNeeded>());
}

std::unique_ptr<cricket::BowlingMatch> cricket::makeBowlingMatch(int oversPerInnings) {
  if (!validOvers(oversPerInnings)) return nullptr;
  return std::make_unique<MatchImpl>(oversPerInnings, std::make_unique<ChosenBowlerNeeded>());
}

std::unique_ptr<cricket::CorrectableMatch> cricket::makeCorrectableMatch(int oversPerInnings) {
  if (!validOvers(oversPerInnings)) return nullptr;
  return std::make_unique<MatchImpl>(oversPerInnings, std::make_unique<ChosenBowlerNeeded>());
}
