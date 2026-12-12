#pragma once
#include <memory>
#include <string>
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

// ---- Email family ----------------------------------------------------------------------------
class EmailNotifier : public Notifier {
 public:
  explicit EmailNotifier(Outbox& outbox) : outbox_(outbox) {}
  bool send(const Message& m) override { return outbox_.deliver("email to " + m.to + ": " + m.text); }

 private:
  Outbox& outbox_;
};

class RetryingEmailNotifier : public EmailNotifier {
 public:
  using EmailNotifier::EmailNotifier;
  bool send(const Message& m) override {
    for (int attempt = 0; attempt < kMaxAttempts; ++attempt) {
      if (EmailNotifier::send(m)) return true;
    }
    return false;
  }
};

class QuietHoursRetryingEmailNotifier : public RetryingEmailNotifier {
 public:
  using RetryingEmailNotifier::RetryingEmailNotifier;
  bool send(const Message& m) override {
    if (!m.urgent && (m.hour >= 22 || m.hour < 7)) return false;
    return RetryingEmailNotifier::send(m);
  }
};

// Support asked for a record of every email outcome. One more level.
class LoggedQuietHoursRetryingEmailNotifier : public QuietHoursRetryingEmailNotifier {
 public:
  LoggedQuietHoursRetryingEmailNotifier(Outbox& outbox, std::vector<std::string>& log)
      : QuietHoursRetryingEmailNotifier(outbox), log_(log) {}
  bool send(const Message& m) override {
    const bool ok = QuietHoursRetryingEmailNotifier::send(m);
    log_.push_back("email " + m.to + (ok ? " sent" : " not sent"));
    return ok;
  }

 private:
  std::vector<std::string>& log_;
};

// ---- SMS family: the same ladder again, copied --------------------------------------------------
class SmsNotifier : public Notifier {
 public:
  explicit SmsNotifier(Outbox& outbox) : outbox_(outbox) {}
  bool send(const Message& m) override { return outbox_.deliver("sms to " + m.to + ": " + m.text.substr(0, kSmsLength)); }

 private:
  Outbox& outbox_;
};

class RetryingSmsNotifier : public SmsNotifier {
 public:
  using SmsNotifier::SmsNotifier;
  bool send(const Message& m) override {
    for (int attempt = 0; attempt < kMaxAttempts; ++attempt) {
      if (SmsNotifier::send(m)) return true;
    }
    return false;
  }
};

class QuietHoursRetryingSmsNotifier : public RetryingSmsNotifier {
 public:
  using RetryingSmsNotifier::RetryingSmsNotifier;
  bool send(const Message& m) override {
    if (!m.urgent && (m.hour >= 22 || m.hour < 7)) return false;
    return RetryingSmsNotifier::send(m);
  }
};

// Settings name a recipe; only the combinations someone wrote a class for exist. Unknown: nullptr.
inline std::unique_ptr<Notifier> makeNotifier(const std::string& recipe, Outbox& outbox, std::vector<std::string>& log) {
  if (recipe == "email") return std::make_unique<EmailNotifier>(outbox);
  if (recipe == "email+retry") return std::make_unique<RetryingEmailNotifier>(outbox);
  if (recipe == "email+retry+quiet") return std::make_unique<QuietHoursRetryingEmailNotifier>(outbox);
  if (recipe == "email+retry+quiet+log") return std::make_unique<LoggedQuietHoursRetryingEmailNotifier>(outbox, log);
  if (recipe == "sms") return std::make_unique<SmsNotifier>(outbox);
  if (recipe == "sms+retry") return std::make_unique<RetryingSmsNotifier>(outbox);
  if (recipe == "sms+retry+quiet") return std::make_unique<QuietHoursRetryingSmsNotifier>(outbox);
  return nullptr;
}
