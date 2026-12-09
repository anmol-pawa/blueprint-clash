// Bad design: a failed trial reopens the breaker from the end of the last open period instead of from now.
#include <algorithm>
#include <deque>
#include <memory>
#include <set>
#include <utility>

#include "api_storm2.h"

namespace {
using namespace cb;

enum class Kind { Consecutive, Rate };

struct Settings {
  Kind kind = Kind::Consecutive;
  int threshold = 0;
  int windowCalls = 0;
  int minimumCalls = 0;
  int failurePercent = 0;
  long long openTicks = 0;
  long long maxOpenTicks = 0;
  bool doubling = false;
  int trials = 0;
};

class Breaker : public CircuitBreaker {
 public:
  Breaker(std::shared_ptr<Clock> clock, Settings s) : clock_(std::move(clock)), s_(s), period_(s.openTicks) {}

  Permit acquire() override {
    const long long now = clock_->now();
    settle(now);
    if (state_ == State::Open) return {false, 0, until_ - now};
    if (state_ == State::HalfOpen) {
      if (admitted_ == s_.trials) return {false, 0, Permit::kUnknown};
      ++admitted_;
    }
    const long long ticket = next_++;
    outstanding_.insert(ticket);
    return {true, ticket, 0};
  }

  void onSuccess(long long ticket) override { report(ticket, false); }
  void onFailure(long long ticket) override { report(ticket, true); }

  State state() const override {
    if (state_ == State::Open && clock_->now() >= until_) return State::HalfOpen;
    return state_;
  }

 private:
  void report(long long ticket, bool failed) {
    const long long now = clock_->now();
    settle(now);
    if (outstanding_.erase(ticket) != 1) return;
    if (state_ == State::Closed) {
      record(failed);
      if (shouldTrip()) open(now);
    } else if (state_ == State::HalfOpen) {
      if (failed) {
        open(now);
      } else {
        ++succeeded_;
        if (succeeded_ == s_.trials) close();
      }
    }
  }

  void record(bool failed) {
    if (s_.kind == Kind::Consecutive) {
      run_ = failed ? run_ + 1 : 0;
      return;
    }
    window_.push_back(failed);
    if (static_cast<int>(window_.size()) > s_.windowCalls) window_.pop_front();
  }

  bool shouldTrip() const {
    if (s_.kind == Kind::Consecutive) return run_ >= s_.threshold;
    const long long calls = static_cast<long long>(window_.size());
    const long long failures = std::count(window_.begin(), window_.end(), true);
    return calls >= s_.minimumCalls && failures * 100 >= s_.failurePercent * calls;
  }

  long long nextPeriod() {
    const long long now = period_;
    if (s_.doubling) period_ = period_ > s_.maxOpenTicks / 2 ? s_.maxOpenTicks : std::min(s_.maxOpenTicks, period_ * 2);
    return now;
  }

  void open(long long now) {
    until_ = (state_ == State::HalfOpen ? until_ : now) + nextPeriod();
    enter(State::Open);
  }

  void close() {
    run_ = 0;
    window_.clear();
    period_ = s_.openTicks;
    enter(State::Closed);
  }

  void settle(long long now) {
    if (state_ == State::Open && now >= until_) {
      admitted_ = 0;
      succeeded_ = 0;
      enter(State::HalfOpen);
    }
  }

  void enter(State next) {
    outstanding_.clear();
    state_ = next;
  }

  std::shared_ptr<Clock> clock_;
  Settings s_;
  State state_ = State::Closed;
  long long until_ = 0;
  long long period_;
  int run_ = 0;
  std::deque<bool> window_;
  int admitted_ = 0;
  int succeeded_ = 0;
  long long next_ = 1;
  std::set<long long> outstanding_;
};

bool valid(const Config& c) { return c.failureThreshold > 0 && c.openTicks > 0 && c.halfOpenTrials > 0; }
}  // namespace

std::unique_ptr<CircuitBreaker> cb::makeBreaker(std::shared_ptr<Clock> clock, Config config) {
  if (clock == nullptr || !valid(config)) return nullptr;
  Settings s;
  s.threshold = config.failureThreshold;
  s.openTicks = config.openTicks;
  s.maxOpenTicks = config.openTicks;
  s.trials = config.halfOpenTrials;
  return std::make_unique<Breaker>(std::move(clock), s);
}

std::unique_ptr<CircuitBreaker> cb::makeRateBreaker(std::shared_ptr<Clock> clock, RateConfig c) {
  const bool window = c.windowCalls > 0 && c.minimumCalls > 0 && c.minimumCalls <= c.windowCalls;
  const bool percent = c.failurePercent >= 1 && c.failurePercent <= 100;
  if (clock == nullptr || !window || !percent || c.openTicks <= 0 || c.halfOpenTrials <= 0) return nullptr;
  Settings s;
  s.kind = Kind::Rate;
  s.windowCalls = c.windowCalls;
  s.minimumCalls = c.minimumCalls;
  s.failurePercent = c.failurePercent;
  s.openTicks = c.openTicks;
  s.maxOpenTicks = c.openTicks;
  s.trials = c.halfOpenTrials;
  return std::make_unique<Breaker>(std::move(clock), s);
}

std::unique_ptr<CircuitBreaker> cb::makeBackoffBreaker(std::shared_ptr<Clock> clock, Config config, long long maxOpenTicks) {
  if (clock == nullptr || !valid(config) || maxOpenTicks < config.openTicks) return nullptr;
  Settings s;
  s.threshold = config.failureThreshold;
  s.openTicks = config.openTicks;
  s.maxOpenTicks = maxOpenTicks;
  s.doubling = true;
  s.trials = config.halfOpenTrials;
  return std::make_unique<Breaker>(std::move(clock), s);
}
