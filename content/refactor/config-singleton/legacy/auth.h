#pragma once
#include <map>
#include <string>
#include <utility>
#include <vector>

// Settings loaded once at start-up. "Everyone needs config, so make it global" -- and now everyone has it.
class Config {
 public:
  static Config& instance() {
    static Config config;
    return config;
  }
  void load(std::map<std::string, int> values) { values_ = std::move(values); }
  int get(const std::string& key, int fallback) const {
    const auto it = values_.find(key);
    return it == values_.end() ? fallback : it->second;
  }

 private:
  Config() = default;
  std::map<std::string, int> values_;
};

// One audit trail for the whole process.
class AuditLog {
 public:
  static AuditLog& instance() {
    static AuditLog log;
    return log;
  }
  void record(const std::string& line) { lines_.push_back(line); }
  void clear() { lines_.clear(); }
  const std::vector<std::string>& lines() const { return lines_; }

 private:
  AuditLog() = default;
  std::vector<std::string> lines_;
};

// Locks a user out for a while after too many wrong passwords.
class LoginGuard {
 public:
  bool attempt(const std::string& user, bool passwordOk, long long now) {
    const int maxFailures = Config::instance().get("max_failures", 3);
    const long long lockoutSeconds = Config::instance().get("lockout_seconds", 60);
    Account& account = accounts_[user];
    if (account.lockedUntil > now) {
      AuditLog::instance().record("locked " + user);
      return false;
    }
    if (passwordOk) {
      account.failures = 0;
      AuditLog::instance().record("ok " + user);
      return true;
    }
    ++account.failures;
    if (account.failures >= maxFailures) {
      account.failures = 0;
      account.lockedUntil = now + lockoutSeconds;
      AuditLog::instance().record("lockout " + user);
    } else {
      AuditLog::instance().record("fail " + user);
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
  std::map<std::string, Account> accounts_;
};

// Hands out session tokens that expire after a configured time.
class SessionStore {
 public:
  std::string open(const std::string& user, long long now) {
    const std::string token = user + "#" + std::to_string(++issued_);
    expiresAt_[token] = now + Config::instance().get("session_ttl_seconds", 900);
    AuditLog::instance().record("session " + token);
    return token;
  }
  bool valid(const std::string& token, long long now) const {
    const auto it = expiresAt_.find(token);
    return it != expiresAt_.end() && now < it->second;
  }

 private:
  int issued_ = 0;
  std::map<std::string, long long> expiresAt_;
};

// The start-up code: loads the globals, then builds the services that read them.
class App {
 public:
  explicit App(std::map<std::string, int> settings) {
    Config::instance().load(std::move(settings));
    AuditLog::instance().clear();
  }
  LoginGuard& guard() { return guard_; }
  SessionStore& sessions() { return sessions_; }
  const std::vector<std::string>& audit() const { return AuditLog::instance().lines(); }

 private:
  LoginGuard guard_;
  SessionStore sessions_;
};
