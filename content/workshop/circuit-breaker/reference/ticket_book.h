#pragma once
#include <set>

// The permits that may still report. A ticket is good for one report, and only in the state period that issued it:
// voidAll() on every transition is what turns a late report into nothing. Numbers are never reused, so an old
// ticket can never be mistaken for a new one. Memory stays bounded by the calls in flight in the current period.
class TicketBook {
 public:
  long long issue() {
    outstanding_.insert(next_);
    return next_++;
  }

  // True once for a ticket issued in the current period; false for anything else.
  bool redeem(long long ticket) { return outstanding_.erase(ticket) == 1; }

  void voidAll() { outstanding_.clear(); }

 private:
  long long next_ = 1;
  std::set<long long> outstanding_;
};
