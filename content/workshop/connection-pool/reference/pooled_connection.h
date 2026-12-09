#pragma once
#include <memory>
#include <utility>

#include "api_storm2.h"

// One connection the pool owns, with the two times every rule is measured from. Moving it moves ownership;
// destroying it closes the connection.
class PooledConnection {
 public:
  PooledConnection(std::unique_ptr<pool::Connection> connection, long long openedAt)
      : connection_(std::move(connection)), openedAt_(openedAt), lastReturned_(openedAt) {}

  pool::Connection& connection() { return *connection_; }
  const pool::Connection& connection() const { return *connection_; }
  long long age(long long now) const { return now - openedAt_; }
  long long idleFor(long long now) const { return now - lastReturned_; }
  void markReturned(long long now) { lastReturned_ = now; }

 private:
  std::unique_ptr<pool::Connection> connection_;
  long long openedAt_;
  long long lastReturned_;
};
