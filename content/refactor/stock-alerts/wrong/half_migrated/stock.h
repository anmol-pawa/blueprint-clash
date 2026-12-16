#pragma once
#include <algorithm>
#include <functional>
#include <map>
#include <sstream>
#include <string>
#include <vector>

// A workshop's parts room. Every change to a part's stock level is one LevelChange event, delivered to each
// subscribed StockObserver in subscription order: the audit log records it, the reorder planner asks for more when a
// part drops to its threshold or runs out (and cancels when it is back above), and the alert board says so.

// One change to one part's stock level. Events are facts, so the fields cannot be changed after the fact.
struct LevelChange {
  const std::string sku;
  const int before;
  const int after;
  const int threshold;
  const bool wasStocked;  // false for a part's first delivery, which is never a comeback

  bool ranOut() const { return before > 0 && after == 0; }
  bool becameLow() const { return !ranOut() && before > threshold && after <= threshold; }
  bool cameBack() const { return wasStocked && before <= threshold && after > threshold; }
};

class StockObserver {
 public:
  virtual ~StockObserver() = default;
  virtual void onLevelChanged(const LevelChange& change) = 0;
};

// Observers are not owned: each must stay alive while subscribed, or unsubscribe first.
class StockRoom {
 public:
  std::function<void(const std::string&, int, int)> onChange;  // sku, level before, level after

  void subscribe(StockObserver& observer) {
    if (!isSubscribed(&observer)) observers_.push_back(&observer);
  }
  void unsubscribe(StockObserver& observer) {
    observers_.erase(std::remove(observers_.begin(), observers_.end(), &observer), observers_.end());
  }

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
  bool isSubscribed(const StockObserver* observer) const {
    return std::find(observers_.begin(), observers_.end(), observer) != observers_.end();
  }

  int thresholdOf(const std::string& sku) const {
    const auto it = thresholds_.find(sku);
    return it == thresholds_.end() ? 0 : it->second;
  }

  void change(const std::string& sku, int after) {
    const LevelChange event{sku, level(sku), after, thresholdOf(sku), levels_.count(sku) > 0};
    levels_[sku] = after;
    if (onChange) onChange(sku, event.before, after);
    // Notify from a copy, in subscription order: a listener may unsubscribe itself (or another) while being told,
    // and one that has left by then hears nothing more.
    const std::vector<StockObserver*> snapshot = observers_;
    for (StockObserver* observer : snapshot) {
      if (isSubscribed(observer)) observer->onLevelChanged(event);
    }
  }

  std::vector<StockObserver*> observers_;
  std::map<std::string, int> levels_;
  std::map<std::string, int> thresholds_;
};

class ReorderPlanner : public StockObserver {
 public:
  void onLevelChanged(const LevelChange& change) override {
    if (change.ranOut() || change.becameLow()) request(change.sku);
    else if (change.cameBack()) cancel(change.sku);
  }
  void request(const std::string& sku) {
    if (std::find(pending_.begin(), pending_.end(), sku) == pending_.end()) pending_.push_back(sku);
  }
  void cancel(const std::string& sku) { pending_.erase(std::remove(pending_.begin(), pending_.end(), sku), pending_.end()); }
  const std::vector<std::string>& pending() const { return pending_; }

 private:
  std::vector<std::string> pending_;
};

class AlertBoard : public StockObserver {
 public:
  void onLevelChanged(const LevelChange& change) override {
    if (change.ranOut()) post("OUT " + change.sku);
    else if (change.becameLow()) post("LOW " + change.sku + " " + std::to_string(change.after));
    else if (change.cameBack()) post("BACK " + change.sku);
  }
  void post(const std::string& line) { lines_.push_back(line); }
  const std::vector<std::string>& lines() const { return lines_; }

 private:
  std::vector<std::string> lines_;
};

class AuditLog : public StockObserver {
 public:
  void onLevelChanged(const LevelChange&) override {}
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

// The composition root: owns the parts room and its listeners and subscribes them once.
class Shop {
 public:
  Shop() {
    room_.onChange = [this](const std::string& sku, int before, int after) { audit_.record(sku, before, after); };
    room_.subscribe(planner_);
    room_.subscribe(board_);
  }
  // The room holds pointers to the members below, so a copy would notify the original's listeners.
  Shop(const Shop&) = delete;
  Shop& operator=(const Shop&) = delete;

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
  void mute() { room_.unsubscribe(board_); }
  void unmute() { room_.subscribe(board_); }

 private:
  // Listeners first, room last: members are destroyed in reverse, so the room goes before anything it points to.
  AuditLog audit_;
  ReorderPlanner planner_;
  AlertBoard board_;
  StockRoom room_;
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
