#pragma once
#include <algorithm>
#include <string>

enum class MethodType { Card, Wallet, BankTransfer, Voucher };

struct Payment {
  MethodType type;
  long long cents;
  std::string country;
};

struct Receipt {
  long long charged;
  long long fee;
  std::string route;
};

// Works, and has for years. Every new payment method so far has meant editing both switches below.
class PaymentProcessor {
 public:
  Receipt process(const Payment& p) const {
    Receipt r{0, 0, ""};
    switch (p.type) {
      case MethodType::Card:
        r.fee = 30 + p.cents * 29 / 1000;
        if (p.country != "US") {
          r.fee += p.cents / 100;
          r.route = "card-intl";
        } else {
          r.route = "card-us";
        }
        break;
      case MethodType::Wallet:
        r.fee = std::max(10LL, p.cents * 34 / 1000);
        r.route = "wallet";
        break;
      case MethodType::BankTransfer:
        r.fee = p.country == "US" ? 25 : 50;
        r.route = p.country == "US" ? "ach" : "wire";
        break;
      case MethodType::Voucher:
        r.fee = 0;
        r.route = "voucher";
        break;
    }
    r.charged = p.cents + r.fee;
    return r;
  }

  long long refundable(const Payment& p, long long requested) const {
    const long long capped = std::min(requested, p.cents);
    switch (p.type) {
      case MethodType::Card:
      case MethodType::Wallet:
        return capped;
      case MethodType::BankTransfer:
        return std::max(0LL, capped - 25);
      case MethodType::Voucher:
        return 0;
    }
    return 0;
  }
};
