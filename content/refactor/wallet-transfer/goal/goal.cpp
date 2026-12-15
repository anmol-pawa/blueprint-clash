#include <optional>
#include <string>
#include <type_traits>
#include <utility>
#include "bp_test.h"
#include "wallet.h"

namespace {
// Detects whether the old raw-value signatures still compile.
template <class T, class = void>
struct HasRawTransfer : std::false_type {};
template <class T>
struct HasRawTransfer<T, std::void_t<decltype(std::declval<T&>().transfer(std::string(), std::string(), std::string(), 0LL))>> : std::true_type {};

template <class T, class = void>
struct HasRawDeposit : std::false_type {};
template <class T>
struct HasRawDeposit<T, std::void_t<decltype(std::declval<T&>().deposit(std::string(), 0LL, std::string()))>> : std::true_type {};

template <class T, class = void>
struct HasRawBalance : std::false_type {};
template <class T>
struct HasRawBalance<T, std::void_t<decltype(std::declval<const T&>().balance(std::string()))>> : std::true_type {};

AccountId id(const char* text) { return *AccountId::parse(text); }
Currency currency(const char* code) { return *Currency::parse(code); }
Money money(const char* amount, const char* code) { return *Money::parse(amount, currency(code)); }
}  // namespace

TEST(Goal, NoRawValueSignatures) {
  EXPECT_FALSE(HasRawTransfer<Wallet>::value);
  EXPECT_FALSE(HasRawDeposit<Wallet>::value);
  EXPECT_FALSE(HasRawBalance<Wallet>::value);
}

TEST(Goal, NoImplicitConversionFromRawValues) {
  // A converting constructor would let "AC-1001", "EUR" or 1250 slip back in unchecked.
  EXPECT_FALSE((std::is_convertible_v<std::string, AccountId>));
  EXPECT_FALSE((std::is_convertible_v<const char*, AccountId>));
  EXPECT_FALSE((std::is_convertible_v<std::string, Currency>));
  EXPECT_FALSE((std::is_convertible_v<long long, Money>));
  EXPECT_FALSE((std::is_convertible_v<AccountId, Currency>));
  EXPECT_FALSE((std::is_constructible_v<AccountId, std::string>));
  EXPECT_FALSE((std::is_constructible_v<Currency, std::string>));
}

TEST(Goal, IdsAndCurrenciesAreParsedOnce) {
  EXPECT_TRUE(AccountId::parse("AC-1001").has_value());
  EXPECT_EQ(AccountId::parse("AC-1001")->str(), std::string("AC-1001"));
  for (const char* bad : {"AC-12", "ac-1001", "AC-10x1", "AC-10011", "", "XX-1001"}) EXPECT_FALSE(AccountId::parse(bad).has_value());
  EXPECT_EQ(Currency::parse("EUR")->code(), std::string("EUR"));
  for (const char* bad : {"eur", "EURO", "EU", "E1R", ""}) EXPECT_FALSE(Currency::parse(bad).has_value());
  EXPECT_TRUE(id("AC-1001") == id("AC-1001"));
  EXPECT_FALSE(id("AC-1001") == id("AC-1002"));
}

TEST(Goal, MoneyParsesFormatsAndAdds) {
  EXPECT_EQ(money("12.5", "EUR").cents(), 1250LL);
  EXPECT_EQ(money("0.05", "EUR").cents(), 5LL);
  EXPECT_EQ(money("7", "USD").str(), std::string("7.00 USD"));
  EXPECT_EQ((money("1.25", "EUR") + money("0.80", "EUR")).str(), std::string("2.05 EUR"));
  EXPECT_EQ((money("1.25", "EUR") - money("0.80", "EUR")).str(), std::string("0.45 EUR"));
  EXPECT_TRUE(money("0.99", "EUR") < money("1", "EUR"));
  EXPECT_TRUE(money("3", "EUR") == money("3.00", "EUR"));
  EXPECT_FALSE(money("3", "EUR") == money("3", "USD"));
  for (const char* bad : {"12.345", "-5", "1e3", ".5", "5.", "ten", "1,50", ""}) EXPECT_FALSE(Money::parse(bad, currency("EUR")).has_value());
  EXPECT_TRUE(Money::parse("0", currency("EUR")).has_value());
}

TEST(Goal, FeeIsItsOwnRule) {
  EXPECT_EQ(transferFee(money("1", "EUR")).str(), std::string("0.10 EUR"));
  EXPECT_EQ(transferFee(money("20.01", "EUR")).str(), std::string("0.11 EUR"));
  EXPECT_EQ(transferFee(money("40", "USD")).str(), std::string("0.20 USD"));
  EXPECT_EQ(transferFee(money("1000", "GBP")).str(), std::string("5.00 GBP"));
}

TEST(Goal, WalletSpeaksInValueTypes) {
  Wallet w;
  EXPECT_EQ(w.open(id("AC-1001"), "Ana", currency("EUR")), std::string("ok"));
  EXPECT_EQ(w.open(id("AC-1002"), "Ben", currency("EUR")), std::string("ok"));
  EXPECT_EQ(w.deposit(id("AC-1001"), money("50", "EUR")), std::string("ok"));
  EXPECT_EQ(w.deposit(id("AC-1001"), money("50", "USD")), std::string("error: currency mismatch"));
  EXPECT_EQ(w.transfer(id("AC-1001"), id("AC-1002"), money("10", "EUR")), std::string("ok"));
  const std::optional<Money> left = w.balance(id("AC-1001"));
  EXPECT_TRUE(left.has_value());
  EXPECT_EQ(left->str(), std::string("39.90 EUR"));
  EXPECT_FALSE(w.balance(id("AC-9999")).has_value());
  EXPECT_EQ(w.feesCollected(currency("EUR")).str(), std::string("0.10 EUR"));
  EXPECT_EQ(w.feesCollected(currency("JPY")).str(), std::string("0.00 JPY"));
}
