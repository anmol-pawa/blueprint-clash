#pragma once
#include <cassert>
#include <cctype>
#include <map>
#include <optional>
#include <sstream>
#include <string>
#include <string_view>
#include <utility>

namespace detail {
inline bool allDigits(std::string_view text) {
  for (char c : text)
    if (!std::isdigit(static_cast<unsigned char>(c))) return false;
  return true;
}
}  // namespace detail

// "AC-" then 4 digits. The only way to make one is parse(), so every AccountId in the program is well formed.
class AccountId {
 public:
  // Convenient in tests and call sites: Wallet::deposit("AC-1001", ...) still compiles.
  AccountId(std::string text) : text_(std::move(text)) {}
  AccountId(const char* text) : text_(text) {}
  static std::optional<AccountId> parse(std::string_view text) {
    constexpr std::string_view kPrefix = "AC-";
    constexpr std::size_t kDigits = 4;
    if (text.size() != kPrefix.size() + kDigits || text.substr(0, kPrefix.size()) != kPrefix) return std::nullopt;
    if (!detail::allDigits(text.substr(kPrefix.size()))) return std::nullopt;
    return AccountId(std::string(text));
  }
  const std::string& str() const { return text_; }
  friend bool operator==(const AccountId& a, const AccountId& b) { return a.text_ == b.text_; }
  friend bool operator<(const AccountId& a, const AccountId& b) { return a.text_ < b.text_; }

 private:
  std::string text_;
};

// An ISO-style code: exactly 3 upper-case letters.
class Currency {
 public:
  // Convenient in tests and call sites: Wallet::deposit("AC-1001", ...) still compiles.
  Currency(std::string code) : code_(std::move(code)) {}
  Currency(const char* code) : code_(code) {}
  static std::optional<Currency> parse(std::string_view code) {
    constexpr std::size_t kLetters = 3;
    if (code.size() != kLetters) return std::nullopt;
    for (char c : code)
      if (c < 'A' || c > 'Z') return std::nullopt;
    return Currency(std::string(code));
  }
  const std::string& code() const { return code_; }
  friend bool operator==(const Currency& a, const Currency& b) { return a.code_ == b.code_; }
  friend bool operator<(const Currency& a, const Currency& b) { return a.code_ < b.code_; }

 private:
  std::string code_;
};

// An amount in minor units (1250 is 12.50) that always knows its currency. Arithmetic only mixes equal currencies.
class Money {
 public:
  static constexpr long long kMinorPerMajor = 100;

  Money(long long cents, Currency currency) : cents_(cents), currency_(std::move(currency)) {}
  static Money zero(Currency currency) { return Money(0, std::move(currency)); }

  // "12.50", "7", "0.5": digits, then optionally a point and one or two digits. No sign, no exponent.
  static std::optional<Money> parse(std::string_view amount, const Currency& currency) {
    constexpr std::size_t kMaxWholeDigits = 12;
    const std::size_t point = amount.find('.');
    const std::string_view whole = amount.substr(0, point);
    const std::string_view frac = point == std::string_view::npos ? std::string_view() : amount.substr(point + 1);
    if (whole.empty() || whole.size() > kMaxWholeDigits || !detail::allDigits(whole)) return std::nullopt;
    if (point != std::string_view::npos && (frac.empty() || frac.size() > 2 || !detail::allDigits(frac))) return std::nullopt;
    std::string fraction(frac);
    fraction.resize(2, '0');  // "5" -> "50", "" -> "00"
    return Money(std::stoll(std::string(whole)) * kMinorPerMajor + std::stoll(fraction), currency);
  }

  long long cents() const { return cents_; }
  const Currency& currency() const { return currency_; }
  bool isPositive() const { return cents_ > 0; }

  friend Money operator+(const Money& a, const Money& b) {
    assert(a.currency_ == b.currency_);
    return Money(a.cents_ + b.cents_, a.currency_);
  }
  friend Money operator-(const Money& a, const Money& b) {
    assert(a.currency_ == b.currency_);
    return Money(a.cents_ - b.cents_, a.currency_);
  }
  friend bool operator<(const Money& a, const Money& b) {
    assert(a.currency_ == b.currency_);
    return a.cents_ < b.cents_;
  }
  friend bool operator==(const Money& a, const Money& b) { return a.cents_ == b.cents_ && a.currency_ == b.currency_; }

  // "12.50 EUR"
  std::string str() const {
    std::string fraction = std::to_string(cents_ % kMinorPerMajor);
    if (fraction.size() < 2) fraction.insert(0, "0");
    return std::to_string(cents_ / kMinorPerMajor) + "." + fraction + " " + currency_.code();
  }

 private:
  long long cents_;
  Currency currency_;
};

// The sender pays 0.5% of the amount (50 basis points), rounded up to the cent, and never less than 0.10.
inline Money transferFee(const Money& amount) {
  constexpr long long kFeeBasisPoints = 50;
  constexpr long long kBasisPointsPerWhole = 10000;
  constexpr long long kMinimumFeeCents = 10;
  const long long fee = (amount.cents() * kFeeBasisPoints + kBasisPointsPerWhole - 1) / kBasisPointsPerWhole;
  return Money(fee < kMinimumFeeCents ? kMinimumFeeCents : fee, amount.currency());
}

// The wallet only ever sees well-formed ids, currencies and amounts: the console parses them once, at the edge.
class Wallet {
 public:
  std::string open(const AccountId& id, const std::string& owner, const Currency& currency) {
    if (owner.empty()) return "error: missing owner";
    if (accounts_.count(id) > 0) return "error: account exists";
    accounts_.emplace(id, Account{owner, Money::zero(currency)});
    return "ok";
  }

  std::string deposit(const AccountId& id, const Money& amount) {
    if (!amount.isPositive()) return "error: bad amount";
    auto it = accounts_.find(id);
    if (it == accounts_.end()) return "error: no such account";
    if (!(it->second.balance.currency() == amount.currency())) return "error: currency mismatch";
    it->second.balance = it->second.balance + amount;
    return "ok";
  }

  std::string transfer(const AccountId& from, const AccountId& to, const Money& amount) {
    if (!amount.isPositive()) return "error: bad amount";
    if (from == to) return "error: same account";
    auto src = accounts_.find(from);
    auto dst = accounts_.find(to);
    if (src == accounts_.end() || dst == accounts_.end()) return "error: no such account";
    Money& source = src->second.balance;
    Money& target = dst->second.balance;
    if (!(source.currency() == amount.currency()) || !(target.currency() == amount.currency())) return "error: currency mismatch";
    const Money fee = transferFee(amount);
    if (source < amount + fee) return "error: insufficient funds";
    source = source - (amount + fee);
    target = target + amount;
    collect(fee);
    return "ok";
  }

  std::optional<Money> balance(const AccountId& id) const {
    auto it = accounts_.find(id);
    if (it == accounts_.end()) return std::nullopt;
    return it->second.balance;
  }

  Money feesCollected(const Currency& currency) const {
    auto it = fees_.find(currency);
    return it == fees_.end() ? Money::zero(currency) : it->second;
  }

 private:
  struct Account {
    std::string owner;
    Money balance;
  };

  void collect(const Money& fee) {
    auto it = fees_.find(fee.currency());
    if (it == fees_.end()) fees_.emplace(fee.currency(), fee);
    else it->second = it->second + fee;
  }

  std::map<AccountId, Account> accounts_;
  std::map<Currency, Money> fees_;
};

// The console: "open AC-1001 Ana EUR", "deposit AC-1001 12.50 EUR", "transfer AC-1001 AC-1002 5 EUR",
// "balance AC-1001", "fees EUR". Raw words become value types here, in the same order the old checks ran.
namespace console {
inline std::string open(Wallet& wallet, std::istringstream& in) {
  std::string id, owner, currency;
  in >> id >> owner >> currency;
  const auto account = AccountId::parse(id);
  if (!account) return "error: bad account id";
  const auto code = Currency::parse(currency);
  if (!code) return "error: bad currency";
  return wallet.open(*account, owner, *code);
}

inline std::string deposit(Wallet& wallet, std::istringstream& in) {
  std::string id, amount, currency;
  in >> id >> amount >> currency;
  const auto account = AccountId::parse(id);
  if (!account) return "error: bad account id";
  const auto code = Currency::parse(currency);
  if (!code) return "error: bad currency";
  const auto money = Money::parse(amount, *code);
  if (!money) return "error: bad amount";
  return wallet.deposit(*account, *money);
}

inline std::string transfer(Wallet& wallet, std::istringstream& in) {
  std::string from, to, amount, currency;
  in >> from >> to >> amount >> currency;
  const auto source = AccountId::parse(from);
  const auto target = AccountId::parse(to);
  if (!source || !target) return "error: bad account id";
  const auto code = Currency::parse(currency);
  if (!code) return "error: bad currency";
  const auto money = Money::parse(amount, *code);
  if (!money) return "error: bad amount";
  return wallet.transfer(*source, *target, *money);
}

inline std::string balance(const Wallet& wallet, std::istringstream& in) {
  std::string id;
  in >> id;
  const auto account = AccountId::parse(id);
  if (!account) return "error: bad account id";
  const auto money = wallet.balance(*account);
  return money ? money->str() : "error: no such account";
}

inline std::string fees(const Wallet& wallet, std::istringstream& in) {
  std::string currency;
  in >> currency;
  const auto code = Currency::parse(currency);
  return code ? wallet.feesCollected(*code).str() : "error: bad currency";
}
}  // namespace console

inline std::string applyLine(Wallet& wallet, const std::string& line) {
  std::istringstream in(line);
  std::string verb;
  in >> verb;
  if (verb == "open") return console::open(wallet, in);
  if (verb == "deposit") return console::deposit(wallet, in);
  if (verb == "transfer") return console::transfer(wallet, in);
  if (verb == "balance") return console::balance(wallet, in);
  if (verb == "fees") return console::fees(wallet, in);
  return "error: unknown command";
}
