#pragma once
#include <memory>
#include <utility>

#include "breaker_phase.h"
#include "open_duration.h"
#include "ticket_book.h"

// The context of the State pattern. It reads the clock, lets time move an open breaker to half-open, turns permits
// into tickets and performs the transitions the phases ask for. Which rule opens it (TripPolicy) and how long it
// stays open (OpenDuration) are injected, so neither storm touches this class.
class BreakerImpl : public cb::CircuitBreaker {
 public:
  BreakerImpl(std::shared_ptr<cb::Clock> clock, std::unique_ptr<TripPolicy> policy, std::unique_ptr<OpenDuration> durations,
              int halfOpenTrials)
      : clock_(std::move(clock)), policy_(std::move(policy)), durations_(std::move(durations)), trials_(halfOpenTrials) {
    phase_ = std::make_unique<ClosedPhase>(*policy_);
  }

  cb::Permit acquire() override {
    const long long now = clock_->now();
    settle(now);
    const Verdict verdict = phase_->admit(now);
    if (!verdict.allowed) return {false, 0, verdict.retryAfter};
    return {true, tickets_.issue(), 0};
  }

  void onSuccess(long long ticket) override { report(ticket, false); }
  void onFailure(long long ticket) override { report(ticket, true); }

  cb::State state() const override {
    return phase_->expired(clock_->now()) ? cb::State::HalfOpen : phase_->state();
  }

 private:
  void report(long long ticket, bool failed) {
    const long long now = clock_->now();
    settle(now);
    if (!tickets_.redeem(ticket)) return;  // unknown, repeated, or from an earlier period
    switch (phase_->onOutcome(failed)) {
      case Transition::Trip: enter(std::make_unique<OpenPhase>(now + durations_->next())); break;
      case Transition::Close:
        policy_->reset();
        durations_->reset();
        enter(std::make_unique<ClosedPhase>(*policy_));
        break;
      case Transition::Stay: break;
    }
  }

  void settle(long long now) {
    if (phase_->expired(now)) enter(std::make_unique<HalfOpenPhase>(trials_));
  }

  void enter(std::unique_ptr<BreakerPhase> next) {
    tickets_.voidAll();
    phase_ = std::move(next);
  }

  std::shared_ptr<cb::Clock> clock_;
  std::unique_ptr<TripPolicy> policy_;
  std::unique_ptr<OpenDuration> durations_;
  int trials_;
  TicketBook tickets_;
  std::unique_ptr<BreakerPhase> phase_;
};
