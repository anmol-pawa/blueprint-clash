#include <string>
#include <type_traits>
#include <vector>
#include "auth.h"
#include "bp_test.h"

namespace {
// A test double the legacy code could never accept: every service writes to whatever sink it is given.
class SpyAudit final : public AuditSink {
 public:
  void record(const std::string& line) override { lines.push_back(line); }
  std::vector<std::string> lines;
};

template <class T, class = void>
struct HasInstance : std::false_type {};
template <class T>
struct HasInstance<T, std::void_t<decltype(T::instance())>> : std::true_type {};
}  // namespace

TEST(Goal, NoGlobalInstances) {
  static_assert(!HasInstance<Config>::value, "Config must not hand out a global instance");
  static_assert(std::is_abstract<AuditSink>::value, "AuditSink must be an interface");
  static_assert(std::has_virtual_destructor<AuditSink>::value, "AuditSink needs a virtual destructor");
  EXPECT_TRUE(true);
}

TEST(Goal, GuardTakesItsPolicyAndSink) {
  SpyAudit spy;
  LoginGuard guard(LoginPolicy{2, 10}, spy);
  guard.attempt("ana", false, 0);
  guard.attempt("ana", false, 0);
  EXPECT_TRUE(guard.isLocked("ana", 9));
  EXPECT_FALSE(guard.isLocked("ana", 10));
  const std::vector<std::string> want = {"fail ana", "lockout ana"};
  EXPECT_TRUE(spy.lines == want);
}

TEST(Goal, SessionsTakeTheirTtlAndSink) {
  SpyAudit spy;
  SessionStore sessions(5, spy);
  const std::string token = sessions.open("ben", 0);
  EXPECT_TRUE(sessions.valid(token, 4));
  EXPECT_FALSE(sessions.valid(token, 5));
  EXPECT_EQ(spy.lines.size(), static_cast<std::size_t>(1));
}

TEST(Goal, TwoAppsDoNotShareState) {
  App strict({{"max_failures", 1}});
  App relaxed({{"max_failures", 5}});
  strict.guard().attempt("cy", false, 0);
  relaxed.guard().attempt("cy", false, 0);
  EXPECT_TRUE(strict.guard().isLocked("cy", 0));
  EXPECT_FALSE(relaxed.guard().isLocked("cy", 0));
  EXPECT_EQ(strict.audit().size(), static_cast<std::size_t>(1));
  EXPECT_EQ(relaxed.audit().size(), static_cast<std::size_t>(1));
}

TEST(Goal, PolicyIsReadFromConfig) {
  const Config config({{"max_failures", 4}, {"lockout_seconds", 7}});
  const LoginPolicy policy = loginPolicyFrom(config);
  EXPECT_EQ(policy.maxFailures, 4);
  EXPECT_EQ(policy.lockoutSeconds, 7LL);
  const LoginPolicy defaults = loginPolicyFrom(Config({}));
  EXPECT_EQ(defaults.maxFailures, 3);
  EXPECT_EQ(defaults.lockoutSeconds, 60LL);
}
