#pragma once
#include <algorithm>
#include <functional>
#include <map>
#include <sstream>
#include <string>
#include <vector>

// A workshop's parts room. Every change to a part's stock level is audited; when a part drops to its low-stock
// threshold or runs out, the reorder planner asks for more and the alert board says so; when it is restocked above
// the threshold, the reorder is cancelled.

class StockRoom {
 public:
  std::function<void(const std::string&, int, int)> onChange;  // sku, level before, level after
  std::function<void(const std::string&, int)> onLow;          // sku, level now
  std::function<void(const std::string&)> onOut;
  std::function<void(const std::string&)> onBack;             // stocked before, above the threshold again

  void setThreshold(const std::string& sku, int threshold) { thresholds_[sku] = threshold; }

  int level(const std::string& sku) const {
    const auto it = levels_.find(sku);
    return it == levels_.end() ? 0 : it->second;
  }

  void receive(const std::string& sku, int quantity) { change(sku, level(sku) + quantity); }

  bool pick(const std::string& sku, int quantity) {
    if (quantity > level(sku)) return false;
    change(sku, level(sku) - quantity);
    return true;
  }

 private:
  int thresholdOf(const std::string& sku) const {
    const auto it = thresholds_.find(sku);
    return it == thresholds_.end() ? 0 : it->second;
  }

  void change(const std::string& sku, int after) {
    const bool wasStocked = levels_.count(sku) > 0;
    const int before = level(sku);
    levels_[sku] = after;
    if (onChange) onChange(sku, before, after);
    const int threshold = thresholdOf(sku);
    if (before > 0 && after == 0) {
      if (onOut) onOut(sku);
    } else if (before > threshold && after <= threshold) {
      if (onLow) onLow(sku, after);
    } else if (wasStocked && before <= threshold && after > threshold) {
      if (onBack) onBack(sku);
    }
  }

  std::map<std::string, int> levels_;
  std::map<std::string, int> thresholds_;
};

class ReorderPlanner {
 public:
  void request(const std::string& sku) {
    if (std::find(pending_.begin(), pending_.end(), sku) == pending_.end()) pending_.push_back(sku);
  }
  void cancel(const std::string& sku) { pending_.erase(std::remove(pending_.begin(), pending_.end(), sku), pending_.end()); }
  const std::vector<std::string>& pending() const { return pending_; }

 private:
  std::vector<std::string> pending_;
};

class AlertBoard {
 public:
  void post(const std::string& line) { lines_.push_back(line); }
  const std::vector<std::string>& lines() const { return lines_; }

 private:
  std::vector<std::string> lines_;
};

class AuditLog {
 public:
  void record(const std::string& sku, int before, int after) {
    entries_.push_back(sku + " " + std::to_string(before) + "->" + std::to_string(after));
  }
  const std::vector<std::string>& entries() const { return entries_; }

 private:
  std::vector<std::string> entries_;
};

inline std::string joined(const std::string& title, const std::vector<std::string>& items, const std::string& separator) {
  if (items.empty()) return title + ": none";
  std::string text = title + ": " + items.front();
  for (std::size_t i = 1; i < items.size(); ++i) text += separator + items[i];
  return text;
}

// The parts room and everything that reacts to it, wired together with callbacks.
class Shop {
 public:
  Shop() { wire(); }

  void setThreshold(const std::string& sku, int threshold) { room_.setThreshold(sku, threshold); }
  std::string receive(const std::string& sku, int quantity) {
    room_.receive(sku, quantity);
    return sku + " " + std::to_string(room_.level(sku));
  }
  std::string pick(const std::string& sku, int quantity) {
    if (!room_.pick(sku, quantity)) return "error: only " + std::to_string(room_.level(sku)) + " " + sku;
    return sku + " " + std::to_string(room_.level(sku));
  }
  std::string level(const std::string& sku) const { return sku + " " + std::to_string(room_.level(sku)); }
  std::string alerts() const { return joined("alerts", board_.lines(), " | "); }
  std::string pending() const { return joined("pending", planner_.pending(), " "); }
  std::string audit() const { return joined("audit", audit_.entries(), ", "); }
  void mute() { muted_ = true; }
  void unmute() { muted_ = false; }

 private:
  void wire() {
    room_.onChange = [this](const std::string& sku, int before, int after) { audit_.record(sku, before, after); };
    room_.onLow = [this](const std::string& sku, int level) {
      planner_.request(sku);
      if (!muted_) board_.post("LOW " + sku + " " + std::to_string(level));
    };
    room_.onOut = [this](const std::string& sku) {
      planner_.request(sku);
      if (!muted_) board_.post("OUT " + sku);
    };
    room_.onBack = [this](const std::string& sku) {
      planner_.cancel(sku);
      if (!muted_) board_.post("BACK " + sku);
    };
  }

  StockRoom room_;
  ReorderPlanner planner_;
  AlertBoard board_;
  AuditLog audit_;
  bool muted_ = false;
};

// The parts-room console: one command per line, one answer per line.
inline std::string applyStockLine(Shop& shop, const std::string& verb, std::istringstream& in) {
  std::string sku;
  int amount = 0;
  if (!(in >> sku >> amount) || amount < 0 || (verb != "threshold" && amount == 0)) return "error: bad input";
  if (verb == "threshold") {
    shop.setThreshold(sku, amount);
    return "ok";
  }
  return verb == "receive" ? shop.receive(sku, amount) : shop.pick(sku, amount);
}

inline std::string applyLine(Shop& shop, const std::string& line) {
  std::istringstream in(line);
  std::string verb;
  in >> verb;
  if (verb == "threshold" || verb == "receive" || verb == "pick") return applyStockLine(shop, verb, in);
  if (verb == "level") {
    std::string sku;
    if (!(in >> sku)) return "error: bad input";
    return shop.level(sku);
  }
  if (verb == "alerts") return shop.alerts();
  if (verb == "pending") return shop.pending();
  if (verb == "audit") return shop.audit();
  if (verb == "mute" || verb == "unmute") {
    if (verb == "mute") shop.mute();
    else shop.unmute();
    return "ok";
  }
  return "error: unknown command";
}
