#pragma once
#include "pooled_connection.h"

// When is a connection too old or too idle to keep? The pool asks; this is the seam the warm-pool storm plugs into.
class RetirePolicy {
 public:
  virtual ~RetirePolicy() = default;
  // Past its lifetime: never lent or kept again, whatever else holds.
  virtual bool expired(const PooledConnection& candidate, long long now) const = 0;
  // May this idle connection be closed for idleness, with `openCount` connections open (the candidate included)?
  virtual bool idledOut(const PooledConnection& candidate, long long now, int openCount) const = 0;
  // How many connections the pool keeps open on its own (maintain() tops up to this).
  virtual int floor() const = 0;
};

class TimeLimits : public RetirePolicy {
 public:
  TimeLimits(long long idleTimeout, long long maxLifetime) : idleTimeout_(idleTimeout), maxLifetime_(maxLifetime) {}

  bool expired(const PooledConnection& candidate, long long now) const override {
    return candidate.age(now) >= maxLifetime_;
  }
  bool idledOut(const PooledConnection& candidate, long long now, int /*openCount*/) const override {
    return candidate.idleFor(now) >= idleTimeout_;
  }
  int floor() const override { return 0; }

 private:
  long long idleTimeout_;
  long long maxLifetime_;
};

// Storm 2: the idle timeout stops at a floor of open connections; the lifetime does not.
class TimeLimitsWithFloor : public RetirePolicy {
 public:
  TimeLimitsWithFloor(long long idleTimeout, long long maxLifetime, int minOpen)
      : limits_(idleTimeout, maxLifetime), minOpen_(minOpen) {}

  bool expired(const PooledConnection& candidate, long long now) const override {
    return limits_.expired(candidate, now);
  }
  bool idledOut(const PooledConnection& candidate, long long now, int openCount) const override {
    return openCount > minOpen_ && limits_.idledOut(candidate, now, openCount);
  }
  int floor() const override { return minOpen_; }

 private:
  TimeLimits limits_;
  int minOpen_;
};
