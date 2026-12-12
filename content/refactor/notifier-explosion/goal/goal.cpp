#include <memory>
#include <string>
#include <type_traits>
#include <vector>
#include "bp_test.h"
#include "notify.h"

namespace {
// A channel the legacy hierarchy never heard of. It fails its first `failures` sends.
class PushNotifier final : public Notifier {
 public:
  PushNotifier(int failures, int& attempts) : failures_(failures), attempts_(attempts) {}
  bool send(const Message&) override { return ++attempts_ > failures_; }

 private:
  int failures_;
  int& attempts_;
};
}  // namespace

TEST(Goal, DecoratorsAreNotifiers) {
  static_assert(std::is_abstract<Notifier>::value, "Notifier must stay an interface");
  static_assert(std::is_base_of<Notifier, Retrying>::value, "Retrying must be a Notifier");
  static_assert(std::is_base_of<Notifier, QuietHours>::value, "QuietHours must be a Notifier");
  static_assert(std::is_base_of<Notifier, Logged>::value, "Logged must be a Notifier");
  EXPECT_TRUE(true);
}

TEST(Goal, RetryWrapsAnyChannel) {
  int attempts = 0;
  Retrying push(std::make_unique<PushNotifier>(2, attempts), 3);
  EXPECT_TRUE(push.send(Message{"ana", "hi", 12}));
  EXPECT_EQ(attempts, 3);
  int more = 0;
  Retrying twice(std::make_unique<PushNotifier>(5, more), 2);
  EXPECT_FALSE(twice.send(Message{"ana", "hi", 12}));
  EXPECT_EQ(more, 2);
}

TEST(Goal, NewCombinationNeedsNoNewClass) {
  Outbox outbox;
  QuietHours sms(std::make_unique<SmsNotifier>(outbox), 22, 7);  // quiet hours without retry
  EXPECT_FALSE(sms.send(Message{"ben", "sale", 23}));
  outbox.failNext(1);
  EXPECT_FALSE(sms.send(Message{"ben", "sale", 12}));  // no retry in this stack
  EXPECT_TRUE(sms.send(Message{"ben", "sale", 12}));
  EXPECT_EQ(outbox.sent().size(), static_cast<std::size_t>(1));
}

TEST(Goal, QuietHoursAreConfigurable) {
  int a = 0;
  QuietHours evening(std::make_unique<PushNotifier>(0, a), 20, 8);
  EXPECT_FALSE(evening.send(Message{"cy", "x", 21}));
  EXPECT_FALSE(evening.send(Message{"cy", "x", 7}));
  EXPECT_TRUE(evening.send(Message{"cy", "x", 8}));
  int b = 0;
  QuietHours lunch(std::make_unique<PushNotifier>(0, b), 12, 14);
  EXPECT_FALSE(lunch.send(Message{"cy", "x", 13}));
  EXPECT_TRUE(lunch.send(Message{"cy", "x", 14}));
  EXPECT_TRUE(lunch.send(Message{"cy", "x", 11}));
  EXPECT_TRUE(lunch.send(Message{"cy", "x", 13, true}));
}

TEST(Goal, LoggingWrapsAnyStack) {
  std::vector<std::string> log;
  int attempts = 0;
  Logged push(std::make_unique<Retrying>(std::make_unique<PushNotifier>(1, attempts), 3), log, "push");
  EXPECT_TRUE(push.send(Message{"dee", "hi", 12}));
  const std::vector<std::string> want = {"push dee sent"};
  EXPECT_TRUE(log == want);
}
