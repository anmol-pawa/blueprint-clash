#pragma once
// Public API for the Circuit breaker library problem. The hidden tests only use what is declared here.
// You implement cb::makeBreaker() (in any of your .cpp files); everything behind it is your design.
#include <memory>

namespace cb {

// A source of time in whole ticks (think milliseconds). It never goes backwards.
// The breaker must read time only through this interface, never from the system clock.
class Clock {
 public:
  virtual ~Clock() = default;
  virtual long long now() const = 0;
};

enum class State { Closed, Open, HalfOpen };

// The answer to "may I call the dependency now?".
//   allowed     true when the call may go ahead. The caller must then report how it went with `ticket`.
//   ticket      a positive number when allowed, 0 when refused. Every permit gets a ticket never used before.
//   retryAfter  0 when allowed. When refused while Open: the exact number of ticks until the breaker lets a
//               trial call through. When refused because every trial call of the half-open state is already out:
//               kUnknown (it depends on how those trials end).
struct Permit {
  static constexpr long long kUnknown = -1;
  bool allowed = false;
  long long ticket = 0;
  long long retryAfter = 0;
};

// failureThreshold  consecutive failed calls that open a closed breaker.
// openTicks         how long the breaker stays open before it lets trial calls through.
// halfOpenTrials    how many trial calls the half-open state lets through; all of them must succeed to close.
struct Config {
  int failureThreshold = 0;
  long long openTicks = 0;
  int halfOpenTrials = 0;
};

// Protects callers from a failing dependency.
//
// Closed: every call is allowed. Each reported failure adds one to a run of consecutive failures and each reported
//   success ends the run. When the run reaches failureThreshold the breaker opens at that tick.
// Open: every call is refused. Once openTicks have passed since it opened (at tick opened + openTicks exactly) the
//   breaker is half-open, whether or not anybody called in between: state() says so too.
// HalfOpen: the first halfOpenTrials calls are allowed as trials and later ones are refused. When every trial has
//   succeeded the breaker closes with a fresh run of zero. A failed trial reopens it at once for another openTicks.
//
// A report counts only for the state period (one stretch of Closed, Open or HalfOpen) whose permit it carries:
// a call admitted before the breaker changed state is reported into nothing, and so is an unknown ticket, a ticket
// of 0 or a ticket reported a second time.
class CircuitBreaker {
 public:
  virtual ~CircuitBreaker() = default;
  virtual Permit acquire() = 0;
  virtual void onSuccess(long long ticket) = 0;
  virtual void onFailure(long long ticket) = 0;
  virtual State state() const = 0;
};

// Returns nullptr when the clock is null or failureThreshold <= 0, openTicks <= 0 or halfOpenTrials <= 0.
std::unique_ptr<CircuitBreaker> makeBreaker(std::shared_ptr<Clock> clock, Config config);

}  // namespace cb
