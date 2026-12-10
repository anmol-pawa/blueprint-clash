#pragma once
#include <cstddef>
#include <optional>
#include <set>
#include <utility>

namespace wf {

// Steps ordered by a time, ties by definition order. Used twice: Ready steps by due time, Running attempts by deadline.
class TimedSteps {
 public:
  void add(long long at, std::size_t step) { entries_.emplace(at, step); }
  void remove(long long at, std::size_t step) { entries_.erase({at, step}); }
  bool empty() const { return entries_.empty(); }

  // Removes and returns the earliest step whose time is at most `now`.
  std::optional<std::pair<long long, std::size_t>> popDue(long long now) {
    if (entries_.empty() || entries_.begin()->first > now) return std::nullopt;
    const auto first = *entries_.begin();
    entries_.erase(entries_.begin());
    return first;
  }

 private:
  std::set<std::pair<long long, std::size_t>> entries_;
};

}  // namespace wf
