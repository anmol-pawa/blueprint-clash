// Bad design: a slot is counted before the factory is called and is not given back when the factory refuses.
#include <deque>
#include <memory>
#include <utility>
#include <vector>

#include "api_storm2.h"

namespace {
using namespace pool;

struct Slot {
  std::unique_ptr<Connection> conn;
  long long openedAt = 0;
  long long returnedAt = 0;
};

struct Request {
  long long deadline = 0;
  Waiter onReady;
};

struct Settings {
  int maxSize = 0;
  long long idleTimeout = 0;
  long long maxLifetime = 0;
  int maxWaiters = 0;
  int minOpen = 0;
};

class Core;

class LeaseImpl : public Lease {
 public:
  LeaseImpl(std::weak_ptr<Core> home, Slot slot) : home_(std::move(home)), slot_(std::move(slot)) {}
  ~LeaseImpl() override;
  Connection& connection() override { return *slot_.conn; }
  void markBroken() override { broken_ = true; }

 private:
  std::weak_ptr<Core> home_;
  Slot slot_;
  bool broken_ = false;
};

class Core : public std::enable_shared_from_this<Core> {
 public:
  Core(std::shared_ptr<Clock> clock, std::shared_ptr<ConnectionFactory> factory, Settings s)
      : clock_(std::move(clock)), factory_(std::move(factory)), s_(s) {}

  std::unique_ptr<Lease> acquire() {
    const long long now = clock_->now();
    answerOverdue(now);
    if (!waiters_.empty()) return nullptr;
    return lendNow(now);
  }

  bool acquireAsync(long long timeout, Waiter onReady) {
    if (timeout <= 0 || !onReady) return false;
    const long long now = clock_->now();
    answerOverdue(now);
    if (waiters_.empty()) {
      if (auto lease = lendNow(now)) {
        onReady(std::move(lease));
        return true;
      }
    }
    if (static_cast<int>(waiters_.size()) >= s_.maxWaiters) return false;
    waiters_.push_back({now + timeout, std::move(onReady)});
    return true;
  }

  void maintain() {
    const long long now = clock_->now();
    answerOverdue(now);
    for (auto it = idle_.begin(); it != idle_.end();) {
      if (expired(*it, now) || idledOut(*it, now)) {
        it = idle_.erase(it);
      } else {
        ++it;
      }
    }
    while (open() < s_.minOpen) {
      auto conn = factory_->open();
      if (!conn) break;
      idle_.push_back({std::move(conn), now, now});
    }
    serveWaiters(now);
  }

  void giveBack(Slot slot, bool broken) {
    const long long now = clock_->now();
    --leased_;
    if (!broken && !expired(slot, now)) {
      slot.returnedAt = now;
      idle_.push_back(std::move(slot));
    }
    answerOverdue(now);
    serveWaiters(now);
  }

  Stats stats() const { return {static_cast<int>(idle_.size()), leased_}; }
  int waiting() const { return static_cast<int>(waiters_.size()); }

 private:
  int open() const { return static_cast<int>(idle_.size()) + leased_; }
  bool expired(const Slot& slot, long long now) const { return now - slot.openedAt >= s_.maxLifetime; }
  bool idledOut(const Slot& slot, long long now) const {
    return open() > s_.minOpen && now - slot.returnedAt >= s_.idleTimeout;
  }

  std::unique_ptr<Lease> lendNow(long long now) {
    while (!idle_.empty()) {
      Slot& top = idle_.back();
      const bool usable = !expired(top, now) && !idledOut(top, now) && top.conn->isAlive();
      Slot taken = std::move(top);
      idle_.pop_back();
      if (usable) return lend(std::move(taken));
    }
    if (open() >= s_.maxSize) return nullptr;
    auto conn = factory_->open();
    if (!conn) {
      ++leased_;  // reserved before knowing whether it would open
      return nullptr;
    }
    return lend({std::move(conn), now, now});
  }

  std::unique_ptr<Lease> lend(Slot slot) {
    ++leased_;
    return std::make_unique<LeaseImpl>(weak_from_this(), std::move(slot));
  }

  void serveWaiters(long long now) {
    while (!waiters_.empty()) {
      auto lease = lendNow(now);
      if (!lease) return;
      Waiter w = std::move(waiters_.front().onReady);
      waiters_.pop_front();
      w(std::move(lease));
    }
  }

  void answerOverdue(long long now) {
    std::vector<Waiter> late;
    for (auto it = waiters_.begin(); it != waiters_.end();) {
      if (it->deadline <= now) {
        late.push_back(std::move(it->onReady));
        it = waiters_.erase(it);
      } else {
        ++it;
      }
    }
    for (auto& w : late) w(nullptr);
  }

  std::shared_ptr<Clock> clock_;
  std::shared_ptr<ConnectionFactory> factory_;
  Settings s_;
  std::deque<Slot> idle_;
  std::deque<Request> waiters_;
  int leased_ = 0;
};

LeaseImpl::~LeaseImpl() {
  if (auto home = home_.lock()) home->giveBack(std::move(slot_), broken_);
}

class Handle : public WaitingPool {
 public:
  explicit Handle(std::shared_ptr<Core> core) : core_(std::move(core)) {}
  std::unique_ptr<Lease> acquire() override { return core_->acquire(); }
  bool acquireAsync(long long timeout, Waiter onReady) override { return core_->acquireAsync(timeout, std::move(onReady)); }
  void maintain() override { core_->maintain(); }
  Stats stats() const override { return core_->stats(); }
  int waiting() const override { return core_->waiting(); }

 private:
  std::shared_ptr<Core> core_;
};

bool valid(const std::shared_ptr<Clock>& clock, const std::shared_ptr<ConnectionFactory>& factory, const Config& c) {
  return clock && factory && c.maxSize > 0 && c.idleTimeout > 0 && c.maxLifetime > 0;
}

std::unique_ptr<Handle> build(std::shared_ptr<Clock> clock, std::shared_ptr<ConnectionFactory> factory, Config c,
                              int maxWaiters, int minOpen) {
  Settings s{c.maxSize, c.idleTimeout, c.maxLifetime, maxWaiters, minOpen};
  return std::make_unique<Handle>(std::make_shared<Core>(std::move(clock), std::move(factory), s));
}
}  // namespace

std::unique_ptr<pool::Pool> pool::makePool(std::shared_ptr<Clock> clock, std::shared_ptr<ConnectionFactory> factory,
                                           Config config) {
  if (!valid(clock, factory, config)) return nullptr;
  return build(std::move(clock), std::move(factory), config, 0, 0);
}

std::unique_ptr<pool::WaitingPool> pool::makeWaitingPool(std::shared_ptr<Clock> clock,
                                                         std::shared_ptr<ConnectionFactory> factory, Config config,
                                                         int maxWaiters) {
  if (!valid(clock, factory, config) || maxWaiters <= 0) return nullptr;
  return build(std::move(clock), std::move(factory), config, maxWaiters, 0);
}

std::unique_ptr<pool::WaitingPool> pool::makeWarmPool(std::shared_ptr<Clock> clock,
                                                      std::shared_ptr<ConnectionFactory> factory, Config config,
                                                      int maxWaiters, int minOpen) {
  if (!valid(clock, factory, config) || maxWaiters <= 0 || minOpen < 0 || minOpen > config.maxSize) return nullptr;
  return build(std::move(clock), std::move(factory), config, maxWaiters, minOpen);
}
