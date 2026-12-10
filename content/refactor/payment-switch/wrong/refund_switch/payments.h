#pragma once
#include <algorithm>
#include <array>
#include <cstddef>
#include <memory>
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

// What varies per payment method, and nothing else. The processor never names a concrete method.
class PaymentMethod {
 public:
  virtual ~PaymentMethod() = default;
  virtual long long fee(const Payment& p) const = 0;
  virtual std::string route(const Payment& p) const = 0;
  virtual long long refundable(const Payment& p, long long requested) const = 0;
};

inline bool isDomestic(const Payment& p) { return p.country == "US"; }
inline long long cappedRefund(const Payment& p, long long requested) { return std::min(requested, p.cents); }

class CardMethod final : public PaymentMethod {
 public:
  long long fee(const Payment& p) const override {
    const long long base = kFixedCents + p.cents * kPerMille / kMille;
    return isDomestic(p) ? base : base + p.cents / kCrossBorderDivisor;
  }
  std::string route(const Payment& p) const override { return isDomestic(p) ? "card-us" : "card-intl"; }
  long long refundable(const Payment& p, long long requested) const override { return cappedRefund(p, requested); }

 private:
  static constexpr long long kFixedCents = 30;
  static constexpr long long kPerMille = 29;
  static constexpr long long kMille = 1000;
  static constexpr long long kCrossBorderDivisor = 100;  // 1 %
};

class WalletMethod final : public PaymentMethod {
 public:
  long long fee(const Payment& p) const override { return std::max(kMinimumCents, p.cents * kPerMille / kMille); }
  std::string route(const Payment&) const override { return "wallet"; }
  long long refundable(const Payment& p, long long requested) const override { return cappedRefund(p, requested); }

 private:
  static constexpr long long kMinimumCents = 10;
  static constexpr long long kPerMille = 34;
  static constexpr long long kMille = 1000;
};

class BankTransferMethod final : public PaymentMethod {
 public:
  long long fee(const Payment& p) const override { return isDomestic(p) ? kDomesticCents : kWireCents; }
  std::string route(const Payment& p) const override { return isDomestic(p) ? "ach" : "wire"; }
  long long refundable(const Payment& p, long long requested) const override {
    return std::max(0LL, cappedRefund(p, requested) - kReturnChargeCents);
  }

 private:
  static constexpr long long kDomesticCents = 25;
  static constexpr long long kWireCents = 50;
  static constexpr long long kReturnChargeCents = 25;
};

class VoucherMethod final : public PaymentMethod {
 public:
  long long fee(const Payment&) const override { return 0; }
  std::string route(const Payment&) const override { return "voucher"; }
  long long refundable(const Payment&, long long) const override { return 0; }
};

class PaymentProcessor {
 public:
  PaymentProcessor() {
    use(MethodType::Card, std::make_unique<CardMethod>());
    use(MethodType::Wallet, std::make_unique<WalletMethod>());
    use(MethodType::BankTransfer, std::make_unique<BankTransferMethod>());
    use(MethodType::Voucher, std::make_unique<VoucherMethod>());
  }

  // Replaces the behaviour for one method type; the processor owns it. A null method is ignored.
  void use(MethodType type, std::unique_ptr<PaymentMethod> method) {
    if (method) methods_[slot(type)] = std::move(method);
  }

  Receipt process(const Payment& p) const {
    const PaymentMethod& m = methodFor(p.type);
    const long long fee = m.fee(p);
    return Receipt{p.cents + fee, fee, m.route(p)};
  }

  // Refunds were "only four lines", so they stayed here for now.
  long long refundable(const Payment& p, long long requested) const {
    const long long capped = std::min(requested, p.cents);
    switch (p.type) {
      case MethodType::Card:
      case MethodType::Wallet:
        return capped;
      case MethodType::BankTransfer:
        return std::max(0LL, capped - kReturnChargeCents);
      case MethodType::Voucher:
        return 0;
    }
    return 0;
  }

 private:
  static constexpr std::size_t kMethodCount = 4;
  static constexpr long long kReturnChargeCents = 25;
  static std::size_t slot(MethodType type) { return static_cast<std::size_t>(type); }
  const PaymentMethod& methodFor(MethodType type) const { return *methods_[slot(type)]; }

  std::array<std::unique_ptr<PaymentMethod>, kMethodCount> methods_;
};
