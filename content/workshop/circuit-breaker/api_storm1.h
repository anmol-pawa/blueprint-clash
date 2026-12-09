#pragma once
// Change Storm 1 adds a second way to decide when to open. Everything from api.h still holds.
#include "api.h"

namespace cb {

// Opens on the failure rate of recent calls instead of a run of consecutive failures.
// While Closed, the breaker keeps the outcomes of the last `windowCalls` reported calls of this closed period (older
// ones drop out). After each report it opens if the window holds at least `minimumCalls` outcomes and
// failures * 100 >= failurePercent * outcomes in the window. Entering Closed starts with an empty window.
// Open and HalfOpen behave exactly as in api.h.
struct RateConfig {
  int windowCalls = 0;
  int minimumCalls = 0;
  int failurePercent = 0;
  long long openTicks = 0;
  int halfOpenTrials = 0;
};

// Returns nullptr when the clock is null, windowCalls <= 0, minimumCalls <= 0 or minimumCalls > windowCalls,
// failurePercent outside 1..100, openTicks <= 0 or halfOpenTrials <= 0. makeBreaker() is unchanged.
std::unique_ptr<CircuitBreaker> makeRateBreaker(std::shared_ptr<Clock> clock, RateConfig config);

}  // namespace cb
