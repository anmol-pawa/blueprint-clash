#include <memory>
#include <type_traits>
#include "bp_test.h"
#include "payments.h"

namespace {
int liveMethods = 0;

// A partner's own voucher rules: the processor has never seen this class.
struct PartnerVoucher : PaymentMethod {
  PartnerVoucher() { ++liveMethods; }
  ~PartnerVoucher() override { --liveMethods; }
  long long fee(const Payment& p) const override { return p.cents / 50; }
  std::string route(const Payment&) const override { return "partner"; }
  long long refundable(const Payment& p, long long requested) const override { return std::min(requested, p.cents) / 2; }
};
}  // namespace

TEST(Goal, PaymentMethodIsAnAbstractInterface) {
  static_assert(std::is_abstract<PaymentMethod>::value, "PaymentMethod must be abstract");
  static_assert(std::has_virtual_destructor<PaymentMethod>::value, "PaymentMethod needs a virtual destructor");
  EXPECT_TRUE(true);
}

TEST(Goal, InjectedMethodDecidesFeeAndRoute) {
  PaymentProcessor pp;
  pp.use(MethodType::Voucher, std::make_unique<PartnerVoucher>());
  const Receipt r = pp.process(Payment{MethodType::Voucher, 5000, "US"});
  EXPECT_EQ(r.fee, 100LL);
  EXPECT_EQ(r.charged, 5100LL);
  EXPECT_EQ(r.route, std::string("partner"));
}

TEST(Goal, InjectedMethodDecidesRefunds) {
  PaymentProcessor pp;
  pp.use(MethodType::Voucher, std::make_unique<PartnerVoucher>());
  EXPECT_EQ(pp.refundable(Payment{MethodType::Voucher, 5000, "US"}, 3000), 1500LL);
}

TEST(Goal, OtherMethodsAreUntouched) {
  PaymentProcessor pp;
  pp.use(MethodType::Voucher, std::make_unique<PartnerVoucher>());
  EXPECT_EQ(pp.process(Payment{MethodType::Card, 1999, "US"}).fee, 87LL);
  EXPECT_EQ(pp.refundable(Payment{MethodType::BankTransfer, 1000, "US"}, 1000), 975LL);
}

TEST(Goal, ProcessorOwnsItsMethods) {
  {
    PaymentProcessor pp;
    pp.use(MethodType::Voucher, std::make_unique<PartnerVoucher>());
    EXPECT_EQ(liveMethods, 1);
    pp.use(MethodType::Voucher, std::make_unique<PartnerVoucher>());
    EXPECT_EQ(liveMethods, 1);  // the replaced method is destroyed, not leaked
    pp.use(MethodType::Wallet, std::make_unique<PartnerVoucher>());
    EXPECT_EQ(liveMethods, 2);
  }
  EXPECT_EQ(liveMethods, 0);
}
