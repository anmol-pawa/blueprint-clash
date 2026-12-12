#include <string>
#include <vector>
#include "auth.h"
#include "bp_test.h"

TEST(Login, LocksAfterMaxFailures) {
  App app({{"max_failures", 3}, {"lockout_seconds", 60}});
  EXPECT_FALSE(app.guard().attempt("ana", false, 0));
  EXPECT_FALSE(app.guard().attempt("ana", false, 1));
  EXPECT_FALSE(app.guard().isLocked("ana", 1));
  EXPECT_FALSE(app.guard().attempt("ana", false, 2));
  EXPECT_TRUE(app.guard().isLocked("ana", 2));
  EXPECT_FALSE(app.guard().attempt("ana", true, 30));  // right password, still locked
}

TEST(Login, LockExpiresAfterLockoutSeconds) {
  App app({{"max_failures", 2}, {"lockout_seconds", 30}});
  app.guard().attempt("ben", false, 100);
  app.guard().attempt("ben", false, 100);
  EXPECT_TRUE(app.guard().isLocked("ben", 129));
  EXPECT_FALSE(app.guard().isLocked("ben", 130));
  EXPECT_TRUE(app.guard().attempt("ben", true, 130));
}

TEST(Login, SuccessResetsTheFailureCount) {
  App app({{"max_failures", 2}});
  app.guard().attempt("cy", false, 0);
  EXPECT_TRUE(app.guard().attempt("cy", true, 1));
  app.guard().attempt("cy", false, 2);
  EXPECT_FALSE(app.guard().isLocked("cy", 2));
}

TEST(Login, DefaultsWhenSettingsAreMissing) {
  App app({});
  app.guard().attempt("dee", false, 0);
  app.guard().attempt("dee", false, 0);
  EXPECT_FALSE(app.guard().isLocked("dee", 0));
  app.guard().attempt("dee", false, 0);
  EXPECT_TRUE(app.guard().isLocked("dee", 59));
  EXPECT_FALSE(app.guard().isLocked("dee", 60));
}

TEST(Login, UsersAreCountedSeparately) {
  App app({{"max_failures", 2}});
  app.guard().attempt("eve", false, 0);
  app.guard().attempt("fin", false, 0);
  EXPECT_FALSE(app.guard().isLocked("eve", 0));
  EXPECT_FALSE(app.guard().isLocked("fin", 0));
}

TEST(Sessions, TtlComesFromSettings) {
  App app({{"session_ttl_seconds", 100}});
  const std::string token = app.sessions().open("gus", 1000);
  EXPECT_TRUE(app.sessions().valid(token, 1099));
  EXPECT_FALSE(app.sessions().valid(token, 1100));
  EXPECT_FALSE(app.sessions().valid("nobody#9", 1000));
}

TEST(Sessions, DefaultTtlAndNumberedTokens) {
  App app({});
  EXPECT_EQ(app.sessions().open("hal", 0), std::string("hal#1"));
  const std::string second = app.sessions().open("ivy", 0);
  EXPECT_EQ(second, std::string("ivy#2"));
  EXPECT_TRUE(app.sessions().valid(second, 899));
  EXPECT_FALSE(app.sessions().valid(second, 900));
}

TEST(Audit, RecordsEveryEventInOrder) {
  App app({{"max_failures", 2}, {"lockout_seconds", 10}});
  app.guard().attempt("jo", false, 0);
  app.guard().attempt("jo", false, 1);
  app.guard().attempt("jo", true, 5);
  app.guard().attempt("jo", true, 11);
  app.sessions().open("jo", 11);
  const std::vector<std::string> want = {"fail jo", "lockout jo", "locked jo", "ok jo", "session jo#1"};
  EXPECT_TRUE(app.audit() == want);
}
