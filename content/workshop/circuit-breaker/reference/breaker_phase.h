#pragma once
#include "api_storm2.h"
#include "trip_policy.h"

// What a reported outcome asks the breaker to do next.
enum class Transition { Stay, Trip, Close };

struct Verdict {
  bool allowed = false;
  long long retryAfter = 0;
};

// The State pattern: each state of the breaker answers admission and outcomes its own way. Transitions are not
// made here; a phase only says which one it wants, and the breaker (the context) performs it.
class BreakerPhase {
 public:
  virtual ~BreakerPhase() = default;
  virtual cb::State state() const = 0;
  virtual Verdict admit(long long now) = 0;
  virtual Transition onOutcome(bool failed) = 0;
  // An open breaker turns half-open with time alone; the others never expire.
  virtual bool expired(long long /*now*/) const { return false; }
};

class ClosedPhase : public BreakerPhase {
 public:
  explicit ClosedPhase(TripPolicy& policy) : policy_(policy) {}
  cb::State state() const override { return cb::State::Closed; }
  Verdict admit(long long /*now*/) override { return {true, 0}; }
  Transition onOutcome(bool failed) override {
    policy_.record(failed);
    return policy_.shouldTrip() ? Transition::Trip : Transition::Stay;
  }

 private:
  TripPolicy& policy_;
};

class OpenPhase : public BreakerPhase {
 public:
  explicit OpenPhase(long long until) : until_(until) {}
  cb::State state() const override { return cb::State::Open; }
  Verdict admit(long long now) override { return {false, until_ - now}; }
  // No permit is issued while open, so no report can arrive for this period.
  Transition onOutcome(bool /*failed*/) override { return Transition::Stay; }
  bool expired(long long now) const override { return now >= until_; }

 private:
  long long until_;
};

class HalfOpenPhase : public BreakerPhase {
 public:
  explicit HalfOpenPhase(int trials) : trials_(trials) {}
  cb::State state() const override { return cb::State::HalfOpen; }
  Verdict admit(long long /*now*/) override {
    if (admitted_ == trials_) return {false, cb::Permit::kUnknown};
    ++admitted_;
    return {true, 0};
  }
  Transition onOutcome(bool failed) override {
    if (failed) return Transition::Trip;
    ++succeeded_;
    return succeeded_ == trials_ ? Transition::Close : Transition::Stay;
  }

 private:
  int trials_;
  int admitted_ = 0;
  int succeeded_ = 0;
};
