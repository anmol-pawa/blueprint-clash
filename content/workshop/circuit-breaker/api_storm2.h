#pragma once
// Change Storm 2 makes a dependency that keeps failing wait longer. Everything from api.h and api_storm1.h still holds.
#include "api_storm1.h"

namespace cb {

// Like makeBreaker(), but the open period grows while trials keep failing. Opening from Closed lasts openTicks.
// Each time a failed trial reopens the breaker, the open period is twice the previous one, capped at maxOpenTicks.
// Closing (every trial succeeded) forgets the history, so the next opening from Closed lasts openTicks again.
// retryAfter while Open is measured against the current period.
// Returns nullptr when makeBreaker() would, or when maxOpenTicks < openTicks.
std::unique_ptr<CircuitBreaker> makeBackoffBreaker(std::shared_ptr<Clock> clock, Config config, long long maxOpenTicks);

}  // namespace cb
