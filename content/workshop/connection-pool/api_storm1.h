#pragma once
// Change Storm 1 lets callers wait for a connection instead of failing at once. Everything from api.h still holds.
#include <functional>

#include "api.h"

namespace pool {

// Called exactly once per queued request: with a lease, or with nullptr when the request timed out.
using Waiter = std::function<void(std::unique_ptr<Lease>)>;

class WaitingPool : public Pool {
 public:
  // If nobody is waiting and a connection can be lent now (same rules as acquire()), calls onReady with it before
  // returning true. Otherwise queues the request and returns true, or returns false without calling onReady when
  // maxWaiters requests are already queued, timeoutTicks <= 0 or onReady is empty.
  //
  // Queued requests are served first come, first served: whenever a connection could be lent (one is given back,
  // a broken one frees a slot, maintain() runs), the oldest request gets it. acquire() returns nullptr while anybody
  // is queued: no jumping the queue. A request still queued at enqueue tick + timeoutTicks is overdue: every call
  // into the pool (acquire, acquireAsync, maintain, a lease given back) first answers overdue requests with nullptr,
  // oldest first. onReady may keep the lease or drop it at once; dropping it gives the connection back as usual.
  virtual bool acquireAsync(long long timeoutTicks, Waiter onReady) = 0;
  // Requests queued and not yet answered.
  virtual int waiting() const = 0;
};

// Returns nullptr when makePool() would, or maxWaiters <= 0. Requests still queued when the pool is destroyed are
// dropped without a call. makePool() is unchanged.
std::unique_ptr<WaitingPool> makeWaitingPool(std::shared_ptr<Clock> clock, std::shared_ptr<ConnectionFactory> factory,
                                             Config config, int maxWaiters);

}  // namespace pool
