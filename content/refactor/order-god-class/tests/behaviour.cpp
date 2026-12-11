#include "bp_test.h"
#include "orders.h"

namespace {
OrderProcessor shop() {
  OrderProcessor op;
  op.addProduct("mug", 1250, 10);
  op.addProduct("tee", 2000, 5);
  op.addProduct("pin", 1005, 3);
  return op;
}
}  // namespace

TEST(Place, ConfirmsChargesAndTakesStock) {
  OrderProcessor op = shop();
  const OrderResult r = op.place(Order{"o1", "ann", "US", {{"mug", 2}, {"tee", 1}}, ""});
  EXPECT_TRUE(r.accepted);
  EXPECT_EQ(r.totalCents, 4815LL);  // 4500 + 7 % tax (315)
  EXPECT_EQ(op.stockOf("mug"), 8);
  EXPECT_EQ(op.stockOf("tee"), 4);
  EXPECT_EQ(op.revenue(), 4815LL);
  EXPECT_EQ(op.openOrders(), 1);
  EXPECT_EQ(op.outbox().back(), std::string("ann: Order o1 confirmed: $48.15"));
}

TEST(Place, CouponComesOffBeforeTax) {
  OrderProcessor op = shop();
  op.restock("tee", 10);
  EXPECT_EQ(op.place(Order{"o1", "bo", "EU", {{"tee", 5}}, "SAVE10"}).totalCents, 10800LL);  // (10000 - 1000) * 1.2
  EXPECT_EQ(op.place(Order{"o2", "bo", "US", {{"mug", 4}}, "FLAT500"}).totalCents, 4815LL);   // 5000 - 500 + 315
  EXPECT_EQ(op.place(Order{"o3", "bo", "JP", {{"mug", 3}}, "FLAT500"}).totalCents, 3750LL);   // under 5000: no discount
}

TEST(Place, RejectsWithAReasonAndChangesNothing) {
  OrderProcessor op = shop();
  EXPECT_EQ(op.place(Order{"a", "cy", "US", {}, ""}).reason, std::string("empty order"));
  EXPECT_EQ(op.place(Order{"b", "cy", "US", {{"mug", 0}}, ""}).reason, std::string("bad quantity"));
  EXPECT_EQ(op.place(Order{"c", "cy", "US", {{"hat", 1}}, ""}).reason, std::string("unknown product hat"));
  EXPECT_EQ(op.place(Order{"d", "cy", "US", {{"mug", 1}}, "HALFOFF"}).reason, std::string("unknown coupon"));
  EXPECT_TRUE(op.place(Order{"e", "cy", "US", {{"mug", 1}}, ""}).accepted);
  const OrderResult dup = op.place(Order{"e", "cy", "US", {{"mug", 1}}, ""});
  EXPECT_FALSE(dup.accepted);
  EXPECT_EQ(dup.reason, std::string("duplicate order id"));
  EXPECT_EQ(dup.totalCents, 0LL);
  EXPECT_EQ(op.stockOf("mug"), 9);
  EXPECT_EQ(op.outbox().back(), std::string("cy: Order e rejected: duplicate order id"));
  EXPECT_EQ(op.outbox().size(), 6u);
}

TEST(Stock, OutOfStockLeavesEveryLineAlone) {
  OrderProcessor op = shop();
  const OrderResult r = op.place(Order{"o1", "di", "US", {{"mug", 1}, {"tee", 9}}, ""});
  EXPECT_FALSE(r.accepted);
  EXPECT_EQ(r.reason, std::string("out of stock"));
  EXPECT_EQ(op.stockOf("mug"), 10);
  EXPECT_EQ(op.revenue(), 0LL);
}

TEST(Stock, RepeatedSkuLinesAreSummed) {
  OrderProcessor op = shop();
  const OrderResult r = op.place(Order{"o1", "ed", "US", {{"tee", 3}, {"tee", 3}}, ""});
  EXPECT_FALSE(r.accepted);
  EXPECT_EQ(op.stockOf("tee"), 5);
  EXPECT_TRUE(op.place(Order{"o2", "ed", "US", {{"tee", 2}, {"tee", 3}}, ""}).accepted);
  EXPECT_EQ(op.stockOf("tee"), 0);
}

TEST(Cancel, RestoresStockAndRevenueOnce) {
  OrderProcessor op = shop();
  op.place(Order{"o1", "fay", "JP", {{"pin", 1}}, ""});
  EXPECT_EQ(op.outbox().back(), std::string("fay: Order o1 confirmed: $10.05"));
  EXPECT_TRUE(op.cancel("o1"));
  EXPECT_EQ(op.stockOf("pin"), 3);
  EXPECT_EQ(op.revenue(), 0LL);
  EXPECT_EQ(op.openOrders(), 0);
  EXPECT_EQ(op.outbox().back(), std::string("fay: Order o1 cancelled: $10.05 refunded"));
  EXPECT_FALSE(op.cancel("o1"));
  EXPECT_FALSE(op.cancel("nope"));
  EXPECT_EQ(op.place(Order{"o1", "fay", "JP", {{"pin", 1}}, ""}).reason, std::string("duplicate order id"));
}

TEST(Stock, RestockAndUnknownSkus) {
  OrderProcessor op = shop();
  op.restock("pin", 2);
  EXPECT_EQ(op.stockOf("pin"), 5);
  EXPECT_EQ(op.stockOf("hat"), 0);
}
