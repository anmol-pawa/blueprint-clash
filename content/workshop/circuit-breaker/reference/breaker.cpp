#include <memory>
#include <utility>

#include "breaker_impl.h"

namespace {
bool valid(const cb::Config& config) {
  return config.failureThreshold > 0 && config.openTicks > 0 && config.halfOpenTrials > 0;
}
}  // namespace

std::unique_ptr<cb::CircuitBreaker> cb::makeBreaker(std::shared_ptr<Clock> clock, Config config) {
  if (clock == nullptr || !valid(config)) return nullptr;
  return std::make_unique<BreakerImpl>(std::move(clock), std::make_unique<ConsecutiveFailures>(config.failureThreshold),
                                       std::make_unique<FixedOpenDuration>(config.openTicks), config.halfOpenTrials);
}

std::unique_ptr<cb::CircuitBreaker> cb::makeRateBreaker(std::shared_ptr<Clock> clock, RateConfig config) {
  const bool window = config.windowCalls > 0 && config.minimumCalls > 0 && config.minimumCalls <= config.windowCalls;
  const bool percent = config.failurePercent >= 1 && config.failurePercent <= 100;
  if (clock == nullptr || !window || !percent || config.openTicks <= 0 || config.halfOpenTrials <= 0) return nullptr;
  return std::make_unique<BreakerImpl>(
      std::move(clock), std::make_unique<FailureRateWindow>(config.windowCalls, config.minimumCalls, config.failurePercent),
      std::make_unique<FixedOpenDuration>(config.openTicks), config.halfOpenTrials);
}

std::unique_ptr<cb::CircuitBreaker> cb::makeBackoffBreaker(std::shared_ptr<Clock> clock, Config config, long long maxOpenTicks) {
  if (clock == nullptr || !valid(config) || maxOpenTicks < config.openTicks) return nullptr;
  return std::make_unique<BreakerImpl>(std::move(clock), std::make_unique<ConsecutiveFailures>(config.failureThreshold),
                                       std::make_unique<DoublingOpenDuration>(config.openTicks, maxOpenTicks),
                                       config.halfOpenTrials);
}
