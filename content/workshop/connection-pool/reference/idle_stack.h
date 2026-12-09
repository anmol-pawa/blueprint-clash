#pragma once
#include <deque>
#include <utility>

#include "pooled_connection.h"

// Idle connections, most recently given back on top. Lending from the top keeps a few connections busy and lets the
// rest idle out; maintenance walks from the bottom, so the longest idle are looked at first.
class IdleStack {
 public:
  bool empty() const { return slots_.empty(); }
  int size() const { return static_cast<int>(slots_.size()); }
  const PooledConnection& newest() const { return slots_.back(); }

  PooledConnection takeNewest() {
    PooledConnection top = std::move(slots_.back());
    slots_.pop_back();
    return top;
  }

  void push(PooledConnection connection) { slots_.push_back(std::move(connection)); }

  // Closes, longest idle first, every connection the predicate picks. The predicate sees the stack as it shrinks.
  template <class ShouldClose>
  void closeWhere(ShouldClose shouldClose) {
    for (auto it = slots_.begin(); it != slots_.end();) {
      it = shouldClose(*it) ? slots_.erase(it) : it + 1;
    }
  }

 private:
  std::deque<PooledConnection> slots_;
};
