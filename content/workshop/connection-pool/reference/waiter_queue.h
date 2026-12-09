#pragma once
#include <deque>
#include <utility>
#include <vector>

#include "api_storm2.h"

// Storm 1: requests waiting for a connection, oldest first, each with the tick at which it gives up.
class WaiterQueue {
 public:
  explicit WaiterQueue(int capacity) : capacity_(capacity) {}

  bool empty() const { return queue_.empty(); }
  int size() const { return static_cast<int>(queue_.size()); }

  bool push(long long deadline, pool::Waiter onReady) {
    if (size() >= capacity_) return false;
    queue_.push_back({deadline, std::move(onReady)});
    return true;
  }

  pool::Waiter popOldest() {
    pool::Waiter oldest = std::move(queue_.front().onReady);
    queue_.pop_front();
    return oldest;
  }

  // Answers every request whose deadline has come with nullptr, oldest first. They all leave the queue before the
  // first callback runs, so a callback that calls back into the pool sees a queue that is already consistent.
  void answerOverdue(long long now) {
    for (pool::Waiter& late : takeOverdue(now)) late(nullptr);
  }

 private:
  std::vector<pool::Waiter> takeOverdue(long long now) {
    std::vector<pool::Waiter> overdue;
    for (auto it = queue_.begin(); it != queue_.end();) {
      if (it->deadline > now) {
        ++it;
        continue;
      }
      overdue.push_back(std::move(it->onReady));
      it = queue_.erase(it);
    }
    return overdue;
  }

  struct Request {
    long long deadline;
    pool::Waiter onReady;
  };
  int capacity_;
  std::deque<Request> queue_;
};
