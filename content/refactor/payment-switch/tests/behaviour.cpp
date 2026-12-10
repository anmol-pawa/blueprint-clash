#include "bp_test.h"
#include "payments.h"

TEST(Card, DomesticFeeIsPercentPlusFixed) {
  const PaymentProcessor pp;
  const Receipt r = pp.process(Payment{MethodType::Card, 1999, "US"});
  EXPECT_EQ(r.fee, 87LL);  // 30 + floor(1999 * 29 / 1000) = 30 + 57
  EXPECT_EQ(r.charged, 2086LL);
  EXPECT_EQ(r.route, std::string("card-us"));
}

TEST(Card, CrossBorderAddsOnePercent) {
  const PaymentProcessor pp;
  const Receipt r = pp.process(Payment{MethodType::Card, 10000, "DE"});
  EXPECT_EQ(r.fee, 420LL);  // 30 + 290 + 100
  EXPECT_EQ(r.route, std::string("card-intl"));
}

TEST(Wallet, FeeHasAFloor) {
  const PaymentProcessor pp;
  EXPECT_EQ(pp.process(Payment{MethodType::Wallet, 100, "US"}).fee, 10LL);
  EXPECT_EQ(pp.process(Payment{MethodType::Wallet, 5000, "FR"}).fee, 170LL);
  EXPECT_EQ(pp.process(Payment{MethodType::Wallet, 5000, "FR"}).route, std::string("wallet"));
}

TEST(BankTransfer, RouteAndFeeDependOnCountry) {
  const PaymentProcessor pp;
  const Receipt us = pp.process(Payment{MethodType::BankTransfer, 50000, "US"});
  const Receipt jp = pp.process(Payment{MethodType::BankTransfer, 50000, "JP"});
  EXPECT_EQ(us.fee, 25LL);
  EXPECT_EQ(us.route, std::string("ach"));
  EXPECT_EQ(jp.fee, 50LL);
  EXPECT_EQ(jp.route, std::string("wire"));
  EXPECT_EQ(jp.charged, 50050LL);
}

TEST(Voucher, IsFreeAndNeverRefunded) {
  const PaymentProcessor pp;
  const Payment v{MethodType::Voucher, 2500, "US"};
  EXPECT_EQ(pp.process(v).fee, 0LL);
  EXPECT_EQ(pp.process(v).charged, 2500LL);
  EXPECT_EQ(pp.process(v).route, std::string("voucher"));
  EXPECT_EQ(pp.refundable(v, 2500), 0LL);
}

TEST(Refund, CappedAtTheAmountPaid) {
  const PaymentProcessor pp;
  EXPECT_EQ(pp.refundable(Payment{MethodType::Card, 1000, "US"}, 400), 400LL);
  EXPECT_EQ(pp.refundable(Payment{MethodType::Card, 1000, "US"}, 5000), 1000LL);
  EXPECT_EQ(pp.refundable(Payment{MethodType::Wallet, 700, "GB"}, 900), 700LL);
}

TEST(Refund, TransferKeepsAReturnChargeButNeverGoesNegative) {
  const PaymentProcessor pp;
  EXPECT_EQ(pp.refundable(Payment{MethodType::BankTransfer, 1000, "US"}, 1000), 975LL);
  EXPECT_EQ(pp.refundable(Payment{MethodType::BankTransfer, 1000, "US"}, 10), 0LL);
}
