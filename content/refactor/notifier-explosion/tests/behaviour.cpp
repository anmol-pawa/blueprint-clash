#include <string>
#include <vector>
#include "bp_test.h"
#include "notify.h"

namespace {
Message day(const std::string& to, const std::string& text) { return Message{to, text, 12}; }
}  // namespace

TEST(Channels, EmailAndSmsFormats) {
  Outbox outbox;
  std::vector<std::string> log;
  EXPECT_TRUE(makeNotifier("email", outbox, log)->send(day("ana", "Your order shipped")));
  EXPECT_TRUE(makeNotifier("sms", outbox, log)->send(day("ben", "Your order shipped today")));
  const std::vector<std::string> want = {"email to ana: Your order shipped", "sms to ben: Your order shipp"};
  EXPECT_TRUE(outbox.sent() == want);
  EXPECT_TRUE(log.empty());
}

TEST(Plain, NoRetryWithoutRetry) {
  Outbox outbox;
  std::vector<std::string> log;
  outbox.failNext(1);
  EXPECT_FALSE(makeNotifier("sms", outbox, log)->send(day("cy", "hi")));
  EXPECT_TRUE(outbox.sent().empty());
}

TEST(Retry, SucceedsWithinThreeAttempts) {
  Outbox outbox;
  std::vector<std::string> log;
  outbox.failNext(2);
  EXPECT_TRUE(makeNotifier("email+retry", outbox, log)->send(day("dee", "code 4711")));
  EXPECT_EQ(outbox.sent().size(), static_cast<std::size_t>(1));
}

TEST(Retry, GivesUpAfterThreeAttempts) {
  Outbox outbox;
  std::vector<std::string> log;
  auto sms = makeNotifier("sms+retry", outbox, log);
  outbox.failNext(3);
  EXPECT_FALSE(sms->send(day("eve", "code 1")));
  EXPECT_TRUE(outbox.sent().empty());
  EXPECT_TRUE(sms->send(day("eve", "code 2")));  // the failures were used up
}

TEST(QuietHours, HoldsNonUrgentMessagesAtNight) {
  Outbox outbox;
  std::vector<std::string> log;
  auto sms = makeNotifier("sms+retry+quiet", outbox, log);
  for (const int hour : {22, 23, 0, 6}) EXPECT_FALSE(sms->send(Message{"fin", "sale", hour}));
  for (const int hour : {7, 12, 21}) EXPECT_TRUE(sms->send(Message{"fin", "sale", hour}));
  EXPECT_EQ(outbox.sent().size(), static_cast<std::size_t>(3));
}

TEST(QuietHours, UrgentMessagesGoThrough) {
  Outbox outbox;
  std::vector<std::string> log;
  auto email = makeNotifier("email+retry+quiet", outbox, log);
  EXPECT_TRUE(email->send(Message{"gus", "card blocked", 3, true}));
  EXPECT_FALSE(email->send(Message{"gus", "newsletter", 3, false}));
  const std::vector<std::string> want = {"email to gus: card blocked"};
  EXPECT_TRUE(outbox.sent() == want);
}

TEST(Log, RecordsEveryOutcome) {
  Outbox outbox;
  std::vector<std::string> log;
  auto email = makeNotifier("email+retry+quiet+log", outbox, log);
  email->send(day("hal", "a"));
  outbox.failNext(3);
  email->send(day("ivy", "b"));
  email->send(Message{"jo", "c", 23});
  const std::vector<std::string> want = {"email hal sent", "email ivy not sent", "email jo not sent"};
  EXPECT_TRUE(log == want);
}

TEST(Factory, UnknownRecipesGiveNull) {
  Outbox outbox;
  std::vector<std::string> log;
  EXPECT_TRUE(makeNotifier("fax", outbox, log) == nullptr);
  EXPECT_TRUE(makeNotifier("email+teleport", outbox, log) == nullptr);
  EXPECT_TRUE(makeNotifier("", outbox, log) == nullptr);
}
