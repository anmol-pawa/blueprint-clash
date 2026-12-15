#pragma once
#include <cctype>
#include <map>
#include <sstream>
#include <string>

// A small multi-currency wallet. Account ids, currency codes and amounts travel through every method as raw
// strings and integers, so each method checks them again, and nothing stops a caller from mixing them up.
class Wallet {
 public:
  // id: "AC-" then 4 digits. currency: 3 upper-case letters, fixed when the account opens.
  std::string open(const std::string& id, const std::string& owner, const std::string& currency) {
    if (!validId(id)) return "error: bad account id";
    if (!validCurrency(currency)) return "error: bad currency";
    if (owner.empty()) return "error: missing owner";
    if (accounts_.count(id) > 0) return "error: account exists";
    accounts_[id] = Account{owner, currency, 0};
    return "ok";
  }

  // cents: the amount in minor units (1250 is 12.50).
  std::string deposit(const std::string& id, long long cents, const std::string& currency) {
    if (!validId(id)) return "error: bad account id";
    if (!validCurrency(currency)) return "error: bad currency";
    if (cents <= 0) return "error: bad amount";
    auto it = accounts_.find(id);
    if (it == accounts_.end()) return "error: no such account";
    if (it->second.currency != currency) return "error: currency mismatch";
    it->second.cents += cents;
    return "ok";
  }

  // The sender pays a fee of 0.5% of the amount, rounded up to the cent, and never less than 0.10.
  std::string transfer(const std::string& from, const std::string& to, const std::string& currency, long long cents) {
    if (!validId(from) || !validId(to)) return "error: bad account id";
    if (!validCurrency(currency)) return "error: bad currency";
    if (cents <= 0) return "error: bad amount";
    if (from == to) return "error: same account";
    auto src = accounts_.find(from);
    auto dst = accounts_.find(to);
    if (src == accounts_.end() || dst == accounts_.end()) return "error: no such account";
    if (src->second.currency != currency || dst->second.currency != currency) return "error: currency mismatch";
    long long fee = (cents * 50 + 9999) / 10000;
    if (fee < 10) fee = 10;
    if (src->second.cents < cents + fee) return "error: insufficient funds";
    src->second.cents -= cents + fee;
    dst->second.cents += cents;
    fees_[currency] += fee;
    return "ok";
  }

  // -1 when there is no such account.
  long long balance(const std::string& id) const {
    auto it = accounts_.find(id);
    return it == accounts_.end() ? -1 : it->second.cents;
  }

  std::string currencyOf(const std::string& id) const {
    auto it = accounts_.find(id);
    return it == accounts_.end() ? "" : it->second.currency;
  }

  long long feesCollected(const std::string& currency) const {
    auto it = fees_.find(currency);
    return it == fees_.end() ? 0 : it->second;
  }

  static bool validId(const std::string& id) {
    if (id.size() != 7 || id.compare(0, 3, "AC-") != 0) return false;
    for (std::size_t i = 3; i < id.size(); ++i)
      if (!std::isdigit(static_cast<unsigned char>(id[i]))) return false;
    return true;
  }

  static bool validCurrency(const std::string& code) {
    if (code.size() != 3) return false;
    for (char c : code)
      if (c < 'A' || c > 'Z') return false;
    return true;
  }

 private:
  struct Account {
    std::string owner;
    std::string currency;
    long long cents = 0;
  };
  std::map<std::string, Account> accounts_;
  std::map<std::string, long long> fees_;
};

// "12.50" -> 1250, "7" -> 700, "0.5" -> 50. Digits, then optionally a point and one or two digits; no sign.
inline bool parseCents(const std::string& text, long long& cents) {
  const std::size_t point = text.find('.');
  const std::string whole = text.substr(0, point);
  const std::string frac = point == std::string::npos ? "" : text.substr(point + 1);
  if (whole.empty() || whole.size() > 12) return false;
  if (point != std::string::npos && (frac.empty() || frac.size() > 2)) return false;
  for (char c : whole + frac)
    if (!std::isdigit(static_cast<unsigned char>(c))) return false;
  cents = std::stoll(whole) * 100 + (frac.empty() ? 0 : std::stoll(frac) * (frac.size() == 1 ? 10 : 1));
  return true;
}

inline std::string formatCents(long long cents, const std::string& currency) {
  const long long rest = cents % 100;
  return std::to_string(cents / 100) + "." + (rest < 10 ? "0" : "") + std::to_string(rest) + " " + currency;
}

// The console: "open AC-1001 Ana EUR", "deposit AC-1001 12.50 EUR", "transfer AC-1001 AC-1002 5 EUR",
// "balance AC-1001", "fees EUR". Returns "ok", a value, or "error: ...".
inline std::string applyLine(Wallet& wallet, const std::string& line) {
  std::istringstream in(line);
  std::string verb;
  in >> verb;
  if (verb == "open") {
    std::string id, owner, currency;
    in >> id >> owner >> currency;
    return wallet.open(id, owner, currency);
  }
  if (verb == "deposit" || verb == "transfer") {
    std::string from, to, amount, currency;
    in >> from;
    if (verb == "transfer") in >> to;
    in >> amount >> currency;
    long long cents = 0;
    if (!Wallet::validId(from) || (verb == "transfer" && !Wallet::validId(to))) return "error: bad account id";
    if (!Wallet::validCurrency(currency)) return "error: bad currency";
    if (!parseCents(amount, cents)) return "error: bad amount";
    return verb == "deposit" ? wallet.deposit(from, cents, currency) : wallet.transfer(from, to, currency, cents);
  }
  if (verb == "balance") {
    std::string id;
    in >> id;
    if (!Wallet::validId(id)) return "error: bad account id";
    const long long cents = wallet.balance(id);
    return cents < 0 ? "error: no such account" : formatCents(cents, wallet.currencyOf(id));
  }
  if (verb == "fees") {
    std::string currency;
    in >> currency;
    if (!Wallet::validCurrency(currency)) return "error: bad currency";
    return formatCents(wallet.feesCollected(currency), currency);
  }
  return "error: unknown command";
}
