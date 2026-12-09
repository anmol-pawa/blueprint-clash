#include <memory>
#include <utility>

#include "pool_core.h"

namespace {
// The public face of a pool. It holds the only strong reference to the core: destroying the handle destroys the
// core, which closes the idle connections and drops queued requests; outstanding leases then find nothing to return to.
class PoolHandle : public pool::WaitingPool {
 public:
  explicit PoolHandle(std::shared_ptr<PoolCore> core) : core_(std::move(core)) {}

  std::unique_ptr<pool::Lease> acquire() override { return core_->acquire(); }
  bool acquireAsync(long long timeoutTicks, pool::Waiter onReady) override {
    return core_->acquireAsync(timeoutTicks, std::move(onReady));
  }
  void maintain() override { core_->maintain(); }
  pool::Stats stats() const override { return core_->stats(); }
  int waiting() const override { return core_->waiting(); }

 private:
  std::shared_ptr<PoolCore> core_;
};

bool valid(const std::shared_ptr<pool::Clock>& clock, const std::shared_ptr<pool::ConnectionFactory>& factory,
           const pool::Config& config) {
  return clock != nullptr && factory != nullptr && config.maxSize > 0 && config.idleTimeout > 0 &&
         config.maxLifetime > 0;
}

std::unique_ptr<PoolHandle> build(std::shared_ptr<pool::Clock> clock, std::shared_ptr<pool::ConnectionFactory> factory,
                                  pool::Config config, std::unique_ptr<RetirePolicy> policy, int maxWaiters) {
  return std::make_unique<PoolHandle>(
      std::make_shared<PoolCore>(std::move(clock), std::move(factory), config.maxSize, std::move(policy), maxWaiters));
}
}  // namespace

std::unique_ptr<pool::Pool> pool::makePool(std::shared_ptr<Clock> clock, std::shared_ptr<ConnectionFactory> factory,
                                           Config config) {
  if (!valid(clock, factory, config)) return nullptr;
  auto limits = std::make_unique<TimeLimits>(config.idleTimeout, config.maxLifetime);
  return build(std::move(clock), std::move(factory), config, std::move(limits), 0);
}

std::unique_ptr<pool::WaitingPool> pool::makeWaitingPool(std::shared_ptr<Clock> clock,
                                                         std::shared_ptr<ConnectionFactory> factory, Config config,
                                                         int maxWaiters) {
  if (!valid(clock, factory, config) || maxWaiters <= 0) return nullptr;
  auto limits = std::make_unique<TimeLimits>(config.idleTimeout, config.maxLifetime);
  return build(std::move(clock), std::move(factory), config, std::move(limits), maxWaiters);
}

std::unique_ptr<pool::WaitingPool> pool::makeWarmPool(std::shared_ptr<Clock> clock,
                                                      std::shared_ptr<ConnectionFactory> factory, Config config,
                                                      int maxWaiters, int minOpen) {
  if (!valid(clock, factory, config) || maxWaiters <= 0 || minOpen < 0 || minOpen > config.maxSize) return nullptr;
  auto limits = std::make_unique<TimeLimitsWithFloor>(config.idleTimeout, config.maxLifetime, minOpen);
  return build(std::move(clock), std::move(factory), config, std::move(limits), maxWaiters);
}
