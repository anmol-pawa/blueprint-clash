#pragma once
#include <deque>

// Decides when a closed breaker should open, from the outcomes reported while it was closed. This is the seam the
// failure-rate storm plugs into: the breaker only ever asks "record this" and "should I open now?".
class TripPolicy {
 public:
  virtual ~TripPolicy() = default;
  virtual void record(bool failed) = 0;
  virtual bool shouldTrip() const = 0;
  // Called when the breaker enters Closed: a new closed period remembers nothing of the last one.
  virtual void reset() = 0;
};

// Opens after `threshold` failures in a row; any success ends the run.
class ConsecutiveFailures : public TripPolicy {
 public:
  explicit ConsecutiveFailures(int threshold) : threshold_(threshold) {}

  void record(bool failed) override { run_ = failed ? run_ + 1 : 0; }
  bool shouldTrip() const override { return run_ >= threshold_; }
  void reset() override { run_ = 0; }

 private:
  int threshold_;
  int run_ = 0;
};

// Opens when the last `windowCalls` outcomes hold at least `minimumCalls` and the failure share reaches the percentage.
// Integer arithmetic (failures * 100 >= percent * calls), so "exactly 50 %" means the same thing on every machine.
class FailureRateWindow : public TripPolicy {
 public:
  FailureRateWindow(int windowCalls, int minimumCalls, int failurePercent)
      : windowCalls_(windowCalls), minimumCalls_(minimumCalls), failurePercent_(failurePercent) {}

  void record(bool failed) override {
    outcomes_.push_back(failed);
    if (failed) ++failures_;
    if (static_cast<int>(outcomes_.size()) > windowCalls_) {
      if (outcomes_.front()) --failures_;
      outcomes_.pop_front();
    }
  }

  bool shouldTrip() const override {
    const long long calls = static_cast<long long>(outcomes_.size());
    return calls >= minimumCalls_ && failures_ * 100LL >= failurePercent_ * calls;
  }

  void reset() override {
    outcomes_.clear();
    failures_ = 0;
  }

 private:
  int windowCalls_;
  int minimumCalls_;
  int failurePercent_;
  std::deque<bool> outcomes_;
  long long failures_ = 0;
};
