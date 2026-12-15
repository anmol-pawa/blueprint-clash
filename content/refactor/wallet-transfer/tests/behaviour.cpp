#include <initializer_list>
#include <string>
#include "bp_test.h"
#include "wallet.h"

namespace {
// Runs console lines and returns the last answer.
std::string run(Wallet& wallet, std::initializer_list<const char*> lines) {
  std::string last;
  for (const char* line : lines) last = applyLine(wallet, line);
  return last;
}

// Two EUR accounts and one USD account, Ana holding 100.00 EUR.
void seed(Wallet& wallet) {
  run(wallet, {"open AC-1001 Ana EUR", "open AC-1002 Ben EUR", "open AC-2001 Cai USD", "deposit AC-1001 100 EUR"});
}
}  // namespace

TEST(Open, ChecksIdCurrencyOwnerAndDuplicates) {
  Wallet w;
  EXPECT_EQ(applyLine(w, "open AC-1001 Ana EUR"), std::string("ok"));
  EXPECT_EQ(applyLine(w, "open AC-1001 Ana EUR"), std::string("error: account exists"));
  EXPECT_EQ(applyLine(w, "open AC-12 Ana EUR"), std::string("error: bad account id"));
  EXPECT_EQ(applyLine(w, "open ac-1003 Ana EUR"), std::string("error: bad account id"));
  EXPECT_EQ(applyLine(w, "open AC-10x3 Ana EUR"), std::string("error: bad account id"));
  EXPECT_EQ(applyLine(w, "open AC-1003 Ana eur"), std::string("error: bad currency"));
  EXPECT_EQ(applyLine(w, "open AC-1003 Ana EURO"), std::string("error: bad currency"));
  EXPECT_EQ(applyLine(w, "open AC-1003 Ana"), std::string("error: bad currency"));
  EXPECT_EQ(applyLine(w, "open AC-1003 Bo GBP"), std::string("ok"));
  EXPECT_EQ(applyLine(w, "balance AC-1003"), std::string("0.00 GBP"));
}

TEST(Deposit, ParsesAmountsToTheCent) {
  Wallet w;
  seed(w);
  EXPECT_EQ(applyLine(w, "balance AC-1001"), std::string("100.00 EUR"));
  EXPECT_EQ(run(w, {"deposit AC-1002 12.5 EUR", "balance AC-1002"}), std::string("12.50 EUR"));
  EXPECT_EQ(run(w, {"deposit AC-1002 0.05 EUR", "balance AC-1002"}), std::string("12.55 EUR"));
  EXPECT_EQ(run(w, {"deposit AC-1002 7 EUR", "balance AC-1002"}), std::string("19.55 EUR"));
}

TEST(Deposit, RejectsBadAmounts) {
  Wallet w;
  seed(w);
  for (const char* line : {"deposit AC-1002 12.345 EUR", "deposit AC-1002 -5 EUR", "deposit AC-1002 1e3 EUR", "deposit AC-1002 .5 EUR",
                           "deposit AC-1002 5. EUR", "deposit AC-1002 0 EUR", "deposit AC-1002 0.00 EUR", "deposit AC-1002 ten EUR",
                           "deposit AC-1002 1,50 EUR"})
    EXPECT_EQ(applyLine(w, line), std::string("error: bad amount"));
  EXPECT_EQ(applyLine(w, "balance AC-1002"), std::string("0.00 EUR"));
}

TEST(Deposit, ChecksTheAccountAndItsCurrency) {
  Wallet w;
  seed(w);
  EXPECT_EQ(applyLine(w, "deposit AC-9999 5 EUR"), std::string("error: no such account"));
  EXPECT_EQ(applyLine(w, "deposit AC-1002 5 USD"), std::string("error: currency mismatch"));
  EXPECT_EQ(applyLine(w, "deposit AC-1002 5 usd"), std::string("error: bad currency"));
  EXPECT_EQ(applyLine(w, "deposit AC-102 5 EUR"), std::string("error: bad account id"));
  EXPECT_EQ(applyLine(w, "deposit AC-102 abc eur"), std::string("error: bad account id"));
  EXPECT_EQ(applyLine(w, "deposit AC-1002 abc eur"), std::string("error: bad currency"));
}

TEST(Transfer, MovesMoneyAndChargesTheSender) {
  Wallet w;
  seed(w);
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1002 40 EUR"), std::string("ok"));
  EXPECT_EQ(applyLine(w, "balance AC-1001"), std::string("59.80 EUR"));
  EXPECT_EQ(applyLine(w, "balance AC-1002"), std::string("40.00 EUR"));
  EXPECT_EQ(applyLine(w, "fees EUR"), std::string("0.20 EUR"));
}

TEST(Transfer, FeeRoundsUpWithAFloor) {
  Wallet w;
  seed(w);
  EXPECT_EQ(run(w, {"transfer AC-1001 AC-1002 1 EUR", "fees EUR"}), std::string("0.10 EUR"));
  EXPECT_EQ(run(w, {"transfer AC-1001 AC-1002 20.01 EUR", "fees EUR"}), std::string("0.21 EUR"));
  EXPECT_EQ(run(w, {"transfer AC-1001 AC-1002 30.01 EUR", "fees EUR"}), std::string("0.37 EUR"));
  EXPECT_EQ(applyLine(w, "balance AC-1001"), std::string("48.61 EUR"));
  EXPECT_EQ(applyLine(w, "fees USD"), std::string("0.00 USD"));
}

TEST(Transfer, NeedsTheAmountPlusTheFee) {
  Wallet w;
  seed(w);
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1002 99.60 EUR"), std::string("error: insufficient funds"));
  EXPECT_EQ(applyLine(w, "balance AC-1001"), std::string("100.00 EUR"));
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1002 99.50 EUR"), std::string("ok"));
  EXPECT_EQ(applyLine(w, "balance AC-1001"), std::string("0.00 EUR"));
}

TEST(Transfer, ErrorOrder) {
  Wallet w;
  seed(w);
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-12 5 eur"), std::string("error: bad account id"));
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1002 x eur"), std::string("error: bad currency"));
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1002 0 EUR"), std::string("error: bad amount"));
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1001 5 EUR"), std::string("error: same account"));
  EXPECT_EQ(applyLine(w, "transfer AC-1009 AC-1009 5 EUR"), std::string("error: same account"));
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1009 5 EUR"), std::string("error: no such account"));
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-2001 5 EUR"), std::string("error: currency mismatch"));
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1002 5 USD"), std::string("error: currency mismatch"));
  EXPECT_EQ(applyLine(w, "transfer AC-1001 AC-1002 5000 EUR"), std::string("error: insufficient funds"));
  EXPECT_EQ(applyLine(w, "balance AC-1001"), std::string("100.00 EUR"));
}

TEST(Console, BalanceFeesAndUnknownVerbs) {
  Wallet w;
  seed(w);
  EXPECT_EQ(applyLine(w, "balance AC-2001"), std::string("0.00 USD"));
  EXPECT_EQ(applyLine(w, "balance AC-7777"), std::string("error: no such account"));
  EXPECT_EQ(applyLine(w, "balance 1001"), std::string("error: bad account id"));
  EXPECT_EQ(applyLine(w, "fees Eur"), std::string("error: bad currency"));
  EXPECT_EQ(applyLine(w, "withdraw AC-1001 5 EUR"), std::string("error: unknown command"));
}
