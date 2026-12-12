#pragma once
#include <algorithm>
#include <memory>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

struct Message {
  std::string to;
  std::string text;
  int hour;  // local hour of day, 0-23
  bool urgent = false;
};

// The delivery gateway. Tests can make the next few deliveries fail.
class Outbox {
 public:
  bool deliver(const std::string& line) {
    if (failuresLeft_ > 0) {
      --failuresLeft_;
      return false;
    }
    sent_.push_back(line);
    return true;
  }
  void failNext(int count) { failuresLeft_ = count; }
  const std::vector<std::string>& sent() const { return sent_; }

 private:
  int failuresLeft_ = 0;
  std::vector<std::string> sent_;
};

class Notifier {
 public:
  virtual ~Notifier() = default;
  virtual bool send(const Message& m) = 0;
};

constexpr int kMaxAttempts = 3;
constexpr std::size_t kSmsLength = 16;
constexpr int kQuietStart = 22;
constexpr int kQuietEnd = 7;

// ---- Channels: how a message leaves the building. Nothing else. ----------------------------------
class EmailNotifier final : public Notifier {
 public:
  explicit EmailNotifier(Outbox& outbox) : outbox_(outbox) {}
  bool send(const Message& m) override { return outbox_.deliver("email to " + m.to + ": " + m.text); }

 private:
  Outbox& outbox_;
};

class SmsNotifier final : public Notifier {
 public:
  explicit SmsNotifier(Outbox& outbox) : outbox_(outbox) {}
  bool send(const Message& m) override { return outbox_.deliver("sms to " + m.to + ": " + m.text.substr(0, kSmsLength)); }

 private:
  Outbox& outbox_;
};

// ---- Decorators: each adds one behaviour around any Notifier and owns what it wraps. ------------
class NotifierDecorator : public Notifier {
 protected:
  explicit NotifierDecorator(std::unique_ptr<Notifier> inner) : inner_(std::move(inner)) {}
  bool forward(const Message& m) { return inner_->send(m); }

 private:
  std::unique_ptr<Notifier> inner_;
};

// Up to `maxAttempts` sends in total; stops at the first success.
class Retrying final : public NotifierDecorator {
 public:
  Retrying(std::unique_ptr<Notifier> inner, int maxAttempts) : NotifierDecorator(std::move(inner)), maxAttempts_(maxAttempts) {}
  bool send(const Message& m) override {
    for (int attempt = 0; attempt < maxAttempts_; ++attempt) {
      if (forward(m)) return true;
    }
    return false;
  }

 private:
  const int maxAttempts_;
};

// Holds back non-urgent messages from `startHour` up to (not including) `endHour`; the window may wrap midnight.
class QuietHours final : public NotifierDecorator {
 public:
  QuietHours(std::unique_ptr<Notifier> inner, int startHour, int endHour)
      : NotifierDecorator(std::move(inner)), startHour_(startHour), endHour_(endHour) {}
  bool send(const Message& m) override { return !m.urgent && isQuiet(m.hour) ? false : forward(m); }

 private:
  bool isQuiet(int hour) const {
    return startHour_ <= endHour_ ? (hour >= startHour_ && hour < endHour_) : (hour >= startHour_ || hour < endHour_);
  }
  const int startHour_;
  const int endHour_;
};

// Records the outcome of everything beneath it. `log` must outlive the decorator.
class Logged final : public NotifierDecorator {
 public:
  Logged(std::unique_ptr<Notifier> inner, std::vector<std::string>& log, std::string label)
      : NotifierDecorator(std::move(inner)), log_(log), label_(std::move(label)) {}
  bool send(const Message& m) override {
    const bool ok = forward(m);
    log_.push_back(label_ + " " + m.to + (ok ? " sent" : " not sent"));
    return ok;
  }

 private:
  std::vector<std::string>& log_;
  const std::string label_;
};

// ---- Recipes: "channel+layer+layer...", each layer wraps the stack built so far. -------------------
inline std::unique_ptr<Notifier> makeChannel(const std::string& name, Outbox& outbox) {
  if (name == "email") return std::make_unique<EmailNotifier>(outbox);
  if (name == "sms") return std::make_unique<SmsNotifier>(outbox);
  return nullptr;
}

inline std::unique_ptr<Notifier> addLayer(const std::string& layer, std::unique_ptr<Notifier> inner, const std::string& channel,
                                          std::vector<std::string>& log) {
  if (layer == "retry") return std::make_unique<Retrying>(std::move(inner), kMaxAttempts);
  if (layer == "quiet") return std::make_unique<QuietHours>(std::move(inner), kQuietStart, kQuietEnd);
  if (layer == "log") return std::make_unique<Logged>(std::move(inner), log, channel);
  return nullptr;
}

// Unknown channel or layer: nullptr, as before. Combinations nobody wrote a class for now work too.
inline std::unique_ptr<Notifier> makeNotifier(const std::string& recipe, Outbox& outbox, std::vector<std::string>& log) {
  std::istringstream parts(recipe);
  std::string channel;
  std::getline(parts, channel, '+');
  std::unique_ptr<Notifier> stack = makeChannel(channel, outbox);
  std::vector<std::string> layers;
  for (std::string layer; std::getline(parts, layer, '+');) layers.push_back(layer);
  // "Logging belongs next to the channel": put it first so it sees the real delivery result.
  std::stable_partition(layers.begin(), layers.end(), [](const std::string& l) { return l == "log"; });
  for (const auto& layer : layers) {
    if (stack) stack = addLayer(layer, std::move(stack), channel, log);
  }
  return stack;
}
