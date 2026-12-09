#pragma once
#include <memory>
#include <utility>

#include "idle_stack.h"
#include "lease_impl.h"
#include "retire_policy.h"
#include "waiter_queue.h"

// The pool's state and rules. It is owned by one shared_ptr inside the PoolHandle and lent out only as weak_ptrs, so
// leases never keep a destroyed pool alive and never reach into one.
class PoolCore : public LeaseReturn, public std::enable_shared_from_this<PoolCore> {
 public:
  PoolCore(std::shared_ptr<pool::Clock> clock, std::shared_ptr<pool::ConnectionFactory> factory, int maxSize,
           std::unique_ptr<RetirePolicy> policy, int maxWaiters)
      : clock_(std::move(clock)), factory_(std::move(factory)), maxSize_(maxSize), policy_(std::move(policy)),
        waiters_(maxWaiters) {}

  std::unique_ptr<pool::Lease> acquire() {
    const long long now = clock_->now();
    waiters_.answerOverdue(now);
    return waiters_.empty() ? lendNow(now) : nullptr;  // no jumping the queue
  }

  bool acquireAsync(long long timeoutTicks, pool::Waiter onReady) {
    if (timeoutTicks <= 0 || !onReady) return false;
    const long long now = clock_->now();
    waiters_.answerOverdue(now);
    if (waiters_.empty()) {
      if (auto lease = lendNow(now)) {
        onReady(std::move(lease));
        return true;
      }
    }
    return waiters_.push(now + timeoutTicks, std::move(onReady));
  }

  void maintain() {
    const long long now = clock_->now();
    waiters_.answerOverdue(now);
    idle_.closeWhere([&](const PooledConnection& candidate) { return retirable(candidate, now); });
    topUp(now);
    serveWaiters(now);
  }

  void giveBack(PooledConnection connection, bool broken) override {
    const long long now = clock_->now();
    --leased_;
    if (!broken && !policy_->expired(connection, now)) {
      connection.markReturned(now);
      idle_.push(std::move(connection));
    }  // otherwise it closes here, and its slot is free
    waiters_.answerOverdue(now);
    serveWaiters(now);
  }

  pool::Stats stats() const { return {idle_.size(), leased_}; }
  int waiting() const { return waiters_.size(); }

 private:
  int openCount() const { return idle_.size() + leased_; }

  bool retirable(const PooledConnection& candidate, long long now) const {
    return policy_->expired(candidate, now) || policy_->idledOut(candidate, now, openCount());
  }

  std::unique_ptr<pool::Lease> lendNow(long long now) {
    while (!idle_.empty()) {
      const PooledConnection& top = idle_.newest();
      const bool usable = !retirable(top, now) && top.connection().isAlive();
      PooledConnection candidate = idle_.takeNewest();
      if (usable) return lend(std::move(candidate));
    }  // each unusable candidate closes as it goes out of scope
    if (openCount() >= maxSize_) return nullptr;
    std::unique_ptr<pool::Connection> opened = factory_->open();
    if (!opened) return nullptr;
    return lend(PooledConnection(std::move(opened), now));
  }

  std::unique_ptr<pool::Lease> lend(PooledConnection connection) {
    ++leased_;
    return std::make_unique<LeaseImpl>(weak_from_this(), std::move(connection));
  }

  // Storm 2: open connections up to the floor; they wait as idle until serveWaiters() hands them out.
  void topUp(long long now) {
    while (openCount() < policy_->floor()) {
      std::unique_ptr<pool::Connection> opened = factory_->open();
      if (!opened) return;
      idle_.push(PooledConnection(std::move(opened), now));
    }
  }

  // The oldest request gets each connection that can be lent. The request leaves the queue before its callback
  // runs, so a callback that drops its lease at once simply serves the next request.
  void serveWaiters(long long now) {
    while (!waiters_.empty()) {
      std::unique_ptr<pool::Lease> lease = lendNow(now);
      if (!lease) return;
      pool::Waiter oldest = waiters_.popOldest();
      oldest(std::move(lease));
    }
  }

  std::shared_ptr<pool::Clock> clock_;
  std::shared_ptr<pool::ConnectionFactory> factory_;
  int maxSize_;
  std::unique_ptr<RetirePolicy> policy_;
  WaiterQueue waiters_;
  IdleStack idle_;
  int leased_ = 0;
};
