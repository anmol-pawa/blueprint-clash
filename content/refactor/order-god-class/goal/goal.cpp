#include <memory>
#include <type_traits>
#include "bp_test.h"
#include "orders.h"

namespace {
int liveNotifiers = 0;

// A notifier the processor has never seen: an SMS gateway, a queue, or a test spy like this one.
struct SpyNotifier : Notifier {
  explicit SpyNotifier(std::vector<std::string>* log) : log_(log) { ++liveNotifiers; }
  ~SpyNotifier() override { --liveNotifiers; }
  void send(const std::string& customer, const std::string& text) override { log_->push_back(customer + "|" + text); }
  std::vector<std::string>* log_;
};
}  // namespace

TEST(Goal, NotifierIsAnAbstractInterface) {
  static_assert(std::is_abstract<Notifier>::value, "Notifier must be abstract");
  static_assert(std::has_virtual_destructor<Notifier>::value, "Notifier needs a virtual destructor");
  EXPECT_TRUE(true);
}

TEST(Goal, InjectedNotifierHearsEveryMessage) {
  std::vector<std::string> log;
  OrderProcessor op(std::make_unique<SpyNotifier>(&log));
  op.addProduct("mug", 1250, 1);
  op.place(Order{"o1", "ann", "JP", {{"mug", 1}}, ""});
  op.place(Order{"o2", "ann", "JP", {{"mug", 1}}, ""});
  op.cancel("o1");
  EXPECT_EQ(log.size(), 3u);
  EXPECT_EQ(log[0], std::string("ann|Order o1 confirmed: $12.50"));
  EXPECT_EQ(log[1], std::string("ann|Order o2 rejected: out of stock"));
  EXPECT_EQ(log[2], std::string("ann|Order o1 cancelled: $12.50 refunded"));
}

TEST(Goal, ProcessorOwnsItsNotifier) {
  std::vector<std::string> log;
  {
    OrderProcessor op(std::make_unique<SpyNotifier>(&log));
    EXPECT_EQ(liveNotifiers, 1);
  }
  EXPECT_EQ(liveNotifiers, 0);
}

TEST(Goal, InventoryStandsAlone) {
  Inventory stock;
  stock.add("tee", 5);
  EXPECT_FALSE(stock.reserve({{"tee", 3}, {"tee", 3}}));  // all or nothing, repeated lines summed
  EXPECT_EQ(stock.available("tee"), 5);
  EXPECT_TRUE(stock.reserve({{"tee", 2}}));
  EXPECT_EQ(stock.available("tee"), 3);
  stock.release({{"tee", 2}});
  EXPECT_EQ(stock.available("tee"), 5);
  EXPECT_EQ(stock.available("hat"), 0);
}

TEST(Goal, PricingStandsAlone) {
  const Pricing pricing;
  EXPECT_TRUE(pricing.knowsCoupon("SAVE10"));
  EXPECT_TRUE(pricing.knowsCoupon(""));
  EXPECT_FALSE(pricing.knowsCoupon("HALFOFF"));
  EXPECT_EQ(pricing.total(10000, "SAVE10", "EU"), 10800LL);
  EXPECT_EQ(pricing.total(4999, "FLAT500", "US"), 5348LL);  // no discount under 5000; 4999 * 7 / 100 = 349
  EXPECT_EQ(pricing.total(5000, "FLAT500", "JP"), 4500LL);
}
