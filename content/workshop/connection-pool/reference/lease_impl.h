#pragma once
#include <memory>
#include <utility>

#include "pooled_connection.h"

// What a lease needs from its pool: somewhere to give the connection back.
class LeaseReturn {
 public:
  virtual ~LeaseReturn() = default;
  virtual void giveBack(PooledConnection connection, bool broken) = 0;
};

// RAII: the lease owns the connection while it is lent, and its destructor is the only way back. It holds its pool
// weakly, so a lease that outlives the pool closes the connection instead of touching freed memory.
class LeaseImpl : public pool::Lease {
 public:
  LeaseImpl(std::weak_ptr<LeaseReturn> home, PooledConnection connection)
      : home_(std::move(home)), connection_(std::move(connection)) {}
  LeaseImpl(const LeaseImpl&) = delete;
  LeaseImpl& operator=(const LeaseImpl&) = delete;

  ~LeaseImpl() override {
    if (auto home = home_.lock()) home->giveBack(std::move(connection_), broken_);
  }

  pool::Connection& connection() override { return connection_.connection(); }
  void markBroken() override { broken_ = true; }

 private:
  std::weak_ptr<LeaseReturn> home_;
  PooledConnection connection_;
  bool broken_ = false;
};
