#pragma once
#include <limits>

namespace wf {

// Strategy: when does an attempt handed out at `started` stop counting?
class AttemptTimeout {
 public:
  static constexpr long long kNever = std::numeric_limits<long long>::max();
  virtual ~AttemptTimeout() = default;
  virtual long long deadline(long long started) const = 0;
};

class NoTimeout final : public AttemptTimeout {
 public:
  long long deadline(long long /*started*/) const override { return kNever; }
};

class FixedTimeout final : public AttemptTimeout {
 public:
  explicit FixedTimeout(long long ticks) : ticks_(ticks) {}
  long long deadline(long long started) const override {
    return started > kNever - ticks_ ? kNever : started + ticks_;
  }

 private:
  long long ticks_;
};

}  // namespace wf
