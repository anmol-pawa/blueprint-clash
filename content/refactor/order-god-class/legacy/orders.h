#pragma once
#include <map>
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

// Started life as "place an order". Since then it has learned stock, prices, coupons, tax, customer
// messages and the revenue figure. It works; every change to any of those touches this one class.
class OrderProcessor {
 public:
  void addProduct(const std::string& sku, long long priceCents, int stock) {
    prices_[sku] = priceCents;
    stock_[sku] += stock;
  }

  void restock(const std::string& sku, int qty) { stock_[sku] += qty; }

  int stockOf(const std::string& sku) const {
    const auto it = stock_.find(sku);
    return it == stock_.end() ? 0 : it->second;
  }

  OrderResult place(const Order& o) {
    const std::string problem = validate(o);
    if (!problem.empty()) return reject(o, problem);
    if (!inStock(o.items)) return reject(o, "out of stock");
    const long long sub = subtotal(o.items);
    const long long taxable = sub - discountFor(o.coupon, sub);
    const long long total = taxable + taxFor(o.region, taxable);
    reserve(o.items);
    placed_[o.id] = Placed{o, total, false};
    revenue_ += total;
    send(o.customer, "Order " + o.id + " confirmed: " + formatCents(total));
    return OrderResult{true, "", total};
  }

  bool cancel(const std::string& id) {
    const auto it = placed_.find(id);
    if (it == placed_.end() || it->second.cancelled) return false;
    it->second.cancelled = true;
    release(it->second.order.items);
    revenue_ -= it->second.total;
    send(it->second.order.customer, "Order " + id + " cancelled: " + formatCents(it->second.total) + " refunded");
    return true;
  }

  long long revenue() const { return revenue_; }

  int openOrders() const {
    int open = 0;
    for (const auto& entry : placed_)
      if (!entry.second.cancelled) ++open;
    return open;
  }

  const std::vector<std::string>& outbox() const { return outbox_; }

 private:
  struct Placed {
    Order order;
    long long total;
    bool cancelled;
  };

  std::string validate(const Order& o) const {
    if (o.items.empty()) return "empty order";
    if (placed_.count(o.id)) return "duplicate order id";
    for (const auto& li : o.items) {
      if (li.qty <= 0) return "bad quantity";
      if (!prices_.count(li.sku)) return "unknown product " + li.sku;
    }
    if (!o.coupon.empty() && o.coupon != "SAVE10" && o.coupon != "FLAT500") return "unknown coupon";
    return "";
  }

  OrderResult reject(const Order& o, const std::string& why) {
    send(o.customer, "Order " + o.id + " rejected: " + why);
    return OrderResult{false, why, 0};
  }

  bool inStock(const std::vector<LineItem>& items) const {
    std::map<std::string, int> wanted;
    for (const auto& li : items) wanted[li.sku] += li.qty;
    for (const auto& w : wanted)
      if (stockOf(w.first) < w.second) return false;
    return true;
  }

  long long subtotal(const std::vector<LineItem>& items) const {
    long long sum = 0;
    for (const auto& li : items) sum += prices_.at(li.sku) * li.qty;
    return sum;
  }

  long long discountFor(const std::string& coupon, long long sub) const {
    if (coupon == "SAVE10") return sub / 10;
    if (coupon == "FLAT500") return sub >= 5000 ? 500 : 0;
    return 0;
  }

  long long taxFor(const std::string& region, long long taxable) const {
    if (region == "EU") return taxable * 20 / 100;
    if (region == "US") return taxable * 7 / 100;
    return 0;
  }

  void reserve(const std::vector<LineItem>& items) {
    for (const auto& li : items) stock_[li.sku] -= li.qty;
  }

  void release(const std::vector<LineItem>& items) {
    for (const auto& li : items) stock_[li.sku] += li.qty;
  }

  void send(const std::string& customer, const std::string& text) { outbox_.push_back(customer + ": " + text); }

  static std::string formatCents(long long cents) {
    const long long frac = cents % 100;
    return "$" + std::to_string(cents / 100) + "." + (frac < 10 ? "0" : "") + std::to_string(frac);
  }

  std::map<std::string, long long> prices_;
  std::map<std::string, int> stock_;
  std::map<std::string, Placed> placed_;
  std::vector<std::string> outbox_;
  long long revenue_ = 0;
};
