#pragma once
#include <cstddef>
#include <optional>
#include <string>
#include <vector>

#include "api.h"

namespace wf {

// The undo half of a saga: the steps to undo, most recently succeeded first, one undo out at a time.
class UndoPlan {
 public:
  // `stack` holds the steps to undo with the first to undo at the back.
  void begin(std::vector<std::size_t> stack) {
    stack_ = std::move(stack);
    begun_ = true;
  }
  bool begun() const { return begun_; }
  bool done() const { return begun_ && stack_.empty(); }

  // The step whose undo may be handed out at `now`, or nullopt.
  std::optional<std::size_t> due(long long now) const {
    if (stack_.empty() || out_ || dueAt_ > now) return std::nullopt;
    return stack_.back();
  }
  int handOut() {
    out_ = true;
    return ++attempt_;
  }

  bool isCurrent(std::size_t step, int attempt) const { return out_ && !stack_.empty() && stack_.back() == step && attempt_ == attempt; }

  void succeeded() {
    stack_.pop_back();
    out_ = false;
    attempt_ = 0;
    dueAt_ = 0;
  }
  void failed(long long retryAt) {
    out_ = false;
    dueAt_ = retryAt;
  }

 private:
  std::vector<std::size_t> stack_;
  bool begun_ = false;
  bool out_ = false;
  int attempt_ = 0;
  long long dueAt_ = 0;
};

}  // namespace wf
