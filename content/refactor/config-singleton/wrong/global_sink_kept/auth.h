#pragma once
#include <map>
#include <string>
#include <utility>
#include <vector>

// Settings loaded once at start-up. A plain value: whoever builds the app owns it and passes it on.
class Config {
 public:
  explicit Config(std::map<std::string, int> values) : values_(std::move(values)) {}
  int get(const std::string& key, int fallback) const {
    const auto it = values_.find(key);
    return it == values_.end() ? fallback : it->second;
  }

 private:
  std::map<std::string, int> values_;
};

// Where audit lines go. Services depend on this interface, never on a particular log.
class AuditSink {
 public:
  virtual ~AuditSink() = default;
  virtual void record(const std::string& line) = 0;
};

// The in-memory trail the app has always kept.
class MemoryAudit final : public AuditSink {
 public:
  void record(const std::string& line) override { lines_.push_back(line); }
  const std::vector<std::string>& lines() const { return lines_; }
  void clear() { lines_.clear(); }

 private:
  std::vector<std::string> lines_;
};

// The two numbers LoginGuard needs, instead of the whole Config.
struct LoginPolicy {
  int maxFailures = 3;
  long long lockoutSeconds = 60;
};

inline LoginPolicy loginPolicyFrom(const Config& config) {
  const LoginPolicy defaults;
  return LoginPolicy{config.get("max_failures", defaults.maxFailures),
                     config.get("lockout_seconds", static_cast<int>(defaults.lockoutSeconds))};
}

constexpr int kDefaultSessionTtlSeconds = 900;

// Locks a user out for a while after too many wrong passwords.
class LoginGuard {
 public:
  // `audit` must outlive the guard.
  LoginGuard(LoginPolicy policy, AuditSink& audit) : policy_(policy), audit_(audit) {}

  bool attempt(const std::string& user, bool passwordOk, long long now) {
    Account& account = accounts_[user];
    if (account.lockedUntil > now) {
      audit_.record("locked " + user);
      return false;
    }
    if (passwordOk) {
      account.failures = 0;
      audit_.record("ok " + user);
      return true;
    }
    ++account.failures;
    if (account.failures >= policy_.maxFailures) {
      account.failures = 0;
      account.lockedUntil = now + policy_.lockoutSeconds;
      audit_.record("lockout " + user);
    } else {
      audit_.record("fail " + user);
    }
    return false;
  }
  bool isLocked(const std::string& user, long long now) const {
    const auto it = accounts_.find(user);
    return it != accounts_.end() && it->second.lockedUntil > now;
  }

 private:
  struct Account {
    int failures = 0;
    long long lockedUntil = 0;
  };
  const LoginPolicy policy_;
  AuditSink& audit_;
  std::map<std::string, Account> accounts_;
};

// Hands out session tokens that expire after `ttlSeconds`.
class SessionStore {
 public:
  // `audit` must outlive the store.
  SessionStore(long long ttlSeconds, AuditSink& audit) : ttlSeconds_(ttlSeconds), audit_(audit) {}

  std::string open(const std::string& user, long long now) {
    const std::string token = user + "#" + std::to_string(++issued_);
    expiresAt_[token] = now + ttlSeconds_;
    audit_.record("session " + token);
    return token;
  }
  bool valid(const std::string& token, long long now) const {
    const auto it = expiresAt_.find(token);
    return it != expiresAt_.end() && now < it->second;
  }

 private:
  const long long ttlSeconds_;
  AuditSink& audit_;
  int issued_ = 0;
  std::map<std::string, long long> expiresAt_;
};

// Still one trail for the whole process, now hidden behind the interface.
inline MemoryAudit& sharedAudit() {
  static MemoryAudit audit;
  return audit;
}

// The composition root: the one place that reads settings and wires the services together.
// Members are built in declaration order, so the audit trail exists before the services that hold it.
class App {
 public:
  explicit App(std::map<std::string, int> settings)
      : config_(std::move(settings)),
        audit_(sharedAudit()),
        guard_(loginPolicyFrom(config_), audit_),
        sessions_(config_.get("session_ttl_seconds", kDefaultSessionTtlSeconds), audit_) {
    audit_.clear();  // start-up wipes the shared trail, as before
  }
  App(const App&) = delete;  // the services hold references into this object
  App& operator=(const App&) = delete;

  LoginGuard& guard() { return guard_; }
  SessionStore& sessions() { return sessions_; }
  const std::vector<std::string>& audit() const { return audit_.lines(); }

 private:
  const Config config_;
  MemoryAudit& audit_;
  LoginGuard guard_;
  SessionStore sessions_;
};
