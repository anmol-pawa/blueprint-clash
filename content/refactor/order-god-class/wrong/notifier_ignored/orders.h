#pragma once
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>

struct LineItem {
  std::string sku;
  int qty;
};

struct Order {
  std::string id;
  std::string customer;
  std::string region;
  std::vector<LineItem> items;
  std::string coupon;  // empty: none
};

struct OrderResult {
  bool accepted;
  std::string reason;
  long long totalCents;
};

// How customers hear about their orders. The processor never knows whether it is email, SMS or a test spy.
class Notifier {
 public:
  virtual ~Notifier() = default;
  virtual void send(const std::string& customer, const std::string& text) = 0;
};

// The default notifier: keeps every message so the existing `outbox()` keeps working.
class OutboxNotifier final : public Notifier {
 public:
  void send(const std::string& customer, const std::string& text) override { messages_.push_back(customer + ": " + text); }
  const std::vector<std::string>& messages() const { return messages_; }

 private:
  std::vector<std::string> messages_;
};

// Stock levels and nothing else. Reservations are all or nothing; repeated lines for one SKU are summed.
class Inventory {
 public:
  void add(const std::string& sku, int qty) { stock_[sku] += qty; }

  int available(const std::string& sku) const {
    const auto it = stock_.find(sku);
    return it == stock_.end() ? 0 : it->second;
  }

  bool reserve(const std::vector<LineItem>& items) {
    std::map<std::string, int> wanted;
    for (const auto& li : items) wanted[li.sku] += li.qty;
    for (const auto& w : wanted)
      if (available(w.first) < w.second) return false;
    for (const auto& li : items) stock_[li.sku] -= li.qty;
    return true;
  }

  void release(const std::vector<LineItem>& items) {
    for (const auto& li : items) stock_[li.sku] += li.qty;
  }

 private:
  std::map<std::string, int> stock_;
};

// Unit prices of known products.
class PriceList {
 public:
  void set(const std::string& sku, long long cents) { prices_[sku] = cents; }
  bool knows(const std::string& sku) const { return prices_.count(sku) > 0; }

  long long subtotal(const std::vector<LineItem>& items) const {
    long long sum = 0;
    for (const auto& li : items) sum += prices_.at(li.sku) * li.qty;
    return sum;
  }

 private:
  std::map<std::string, long long> prices_;
};

// Coupons and tax: pure arithmetic on cents, so it can be tested without stock or orders.
class Pricing {
 public:
  bool knowsCoupon(const std::string& coupon) const { return coupon.empty() || coupon == kTenPercent || coupon == kFlat; }

  long long discount(const std::string& coupon, long long subtotal) const {
    if (coupon == kTenPercent) return subtotal / kTenPercentDivisor;
    if (coupon == kFlat) return subtotal >= kFlatThresholdCents ? kFlatCents : 0;
    return 0;
  }

  long long tax(const std::string& region, long long taxable) const {
    if (region == "EU") return taxable * kEuTaxPercent / kPercent;
    if (region == "US") return taxable * kUsTaxPercent / kPercent;
    return 0;
  }

  // The coupon comes off first; tax is charged on what remains.
  long long total(long long subtotal, const std::string& coupon, const std::string& region) const {
    const long long taxable = subtotal - discount(coupon, subtotal);
    return taxable + tax(region, taxable);
  }

 private:
  static constexpr const char* kTenPercent = "SAVE10";
  static constexpr const char* kFlat = "FLAT500";
  static constexpr long long kTenPercentDivisor = 10;
  static constexpr long long kFlatThresholdCents = 5000;
  static constexpr long long kFlatCents = 500;
  static constexpr long long kEuTaxPercent = 20;
  static constexpr long long kUsTaxPercent = 7;
  static constexpr long long kPercent = 100;
};

struct PlacedOrder {
  Order order;
  long long total;
};

// Placed orders, their cancellations and the revenue they add up to.
class OrderBook {
 public:
  bool has(const std::string& id) const { return orders_.count(id) > 0; }

  void record(const Order& order, long long total) {
    orders_[order.id] = Entry{PlacedOrder{order, total}, false};
    revenue_ += total;
  }

  // The order it cancelled, or nothing if the id is unknown or already cancelled.
  std::optional<PlacedOrder> cancel(const std::string& id) {
    const auto it = orders_.find(id);
    if (it == orders_.end() || it->second.cancelled) return std::nullopt;
    it->second.cancelled = true;
    revenue_ -= it->second.placed.total;
    return it->second.placed;
  }

  long long revenue() const { return revenue_; }

  int openCount() const {
    int open = 0;
    for (const auto& entry : orders_)
      if (!entry.second.cancelled) ++open;
    return open;
  }

 private:
  struct Entry {
    PlacedOrder placed;
    bool cancelled;
  };
  std::map<std::string, Entry> orders_;
  long long revenue_ = 0;
};

inline std::string formatCents(long long cents) {
  const long long frac = cents % 100;
  return "$" + std::to_string(cents / 100) + "." + (frac < 10 ? "0" : "") + std::to_string(frac);
}

// Coordinates the collaborators in the order the business rules need; owns no rule of its own.
class OrderProcessor {
 public:
  OrderProcessor() : OrderProcessor(nullptr) {}

  // Takes ownership of the notifier. Null means "use the built-in outbox".
  explicit OrderProcessor(std::unique_ptr<Notifier> notifier) : notifier_(std::move(notifier)) {
    if (notifier_) return;
    auto box = std::make_unique<OutboxNotifier>();
    outbox_ = box.get();
    notifier_ = std::move(box);
  }

  void addProduct(const std::string& sku, long long priceCents, int stock) {
    prices_.set(sku, priceCents);
    inventory_.add(sku, stock);
  }
  void restock(const std::string& sku, int qty) { inventory_.add(sku, qty); }
  int stockOf(const std::string& sku) const { return inventory_.available(sku); }

  OrderResult place(const Order& o) {
    const std::string problem = validate(o);
    if (!problem.empty()) return reject(o, problem);
    if (!inventory_.reserve(o.items)) return reject(o, "out of stock");
    const long long total = pricing_.total(prices_.subtotal(o.items), o.coupon, o.region);
    book_.record(o, total);
    log_.send(o.customer, "Order " + o.id + " confirmed: " + formatCents(total));
    return OrderResult{true, "", total};
  }

  bool cancel(const std::string& id) {
    const std::optional<PlacedOrder> cancelled = book_.cancel(id);
    if (!cancelled) return false;
    inventory_.release(cancelled->order.items);
    log_.send(cancelled->order.customer, "Order " + id + " cancelled: " + formatCents(cancelled->total) + " refunded");
    return true;
  }

  long long revenue() const { return book_.revenue(); }
  int openOrders() const { return book_.openCount(); }

  // Messages sent through the built-in outbox; empty when a notifier was injected. Kept for existing callers.
  const std::vector<std::string>& outbox() const {
    static const std::vector<std::string> kNone;
    return outbox_ ? log_.messages() : kNone;
  }

 private:
  std::string validate(const Order& o) const {
    if (o.items.empty()) return "empty order";
    if (book_.has(o.id)) return "duplicate order id";
    for (const auto& li : o.items) {
      if (li.qty <= 0) return "bad quantity";
      if (!prices_.knows(li.sku)) return "unknown product " + li.sku;
    }
    if (!pricing_.knowsCoupon(o.coupon)) return "unknown coupon";
    return "";
  }

  OrderResult reject(const Order& o, const std::string& why) {
    log_.send(o.customer, "Order " + o.id + " rejected: " + why);
    return OrderResult{false, why, 0};
  }

  std::unique_ptr<Notifier> notifier_;
  const OutboxNotifier* outbox_ = nullptr;  // set when no notifier was injected
  OutboxNotifier log_;  // every message still lands here; the injected notifier is only stored
  Inventory inventory_;
  PriceList prices_;
  Pricing pricing_;
  OrderBook book_;
};
