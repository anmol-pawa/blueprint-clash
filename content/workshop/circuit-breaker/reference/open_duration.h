#pragma once
#include <algorithm>

// How long each opening lasts. The breaker asks once per opening; reset() is called when it closes.
class OpenDuration {
 public:
  virtual ~OpenDuration() = default;
  virtual long long next() = 0;
  virtual void reset() = 0;
};

class FixedOpenDuration : public OpenDuration {
 public:
  explicit FixedOpenDuration(long long ticks) : ticks_(ticks) {}
  long long next() override { return ticks_; }
  void reset() override {}

 private:
  long long ticks_;
};

// Doubles after every opening until the cap. The first opening after a reset lasts `base`.
class DoublingOpenDuration : public OpenDuration {
 public:
  DoublingOpenDuration(long long base, long long cap) : base_(base), cap_(cap), current_(base) {}

  long long next() override {
    const long long now = current_;
    current_ = current_ > cap_ / 2 ? cap_ : std::min(cap_, current_ * 2);  // no overflow near the cap
    return now;
  }

  void reset() override { current_ = base_; }

 private:
  long long base_;
  long long cap_;
  long long current_;
};
