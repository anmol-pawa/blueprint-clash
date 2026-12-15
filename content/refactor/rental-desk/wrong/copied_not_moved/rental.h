#pragma once
#include <algorithm>
#include <map>
#include <optional>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

// The tool library's front desk. Members borrow a tool for a booked number of days and leave a deposit;
// when the tool comes back the desk works out the charge and what is refunded or still owed.

class Member {
 public:
  Member(std::string name, std::string tier) : name_(std::move(name)), tier_(std::move(tier)) {}
  const std::string& name() const { return name_; }
  const std::string& tier() const { return tier_; }
  int lateReturns() const { return lateReturns_; }
  void setLateReturns(int count) { lateReturns_ = count; }

  // Copied from the desk so that the new API exists; the desk still uses its own versions.
  int discountPercent() const { return tier_ == "plus" ? 10 : 0; }
  bool mayBorrow(int activeRentals) const { return lateReturns_ < 3 && activeRentals < (tier_ == "plus" ? 4 : 2); }
  void recordLateReturn() { ++lateReturns_; }

 private:
  std::string name_;
  std::string tier_;
  int lateReturns_ = 0;
};

class Rental {
 public:
  Rental(int id, std::string member, std::string tool, long long dailyCents, int start, int days, long long depositCents)
      : id_(id), member_(std::move(member)), tool_(std::move(tool)), dailyCents_(dailyCents), start_(start), days_(days),
        depositCents_(depositCents) {}
  int id() const { return id_; }
  const std::string& member() const { return member_; }
  const std::string& tool() const { return tool_; }
  long long dailyCents() const { return dailyCents_; }
  int start() const { return start_; }
  int days() const { return days_; }
  long long depositCents() const { return depositCents_; }
  std::optional<int> returnedOn() const { return returnedOn_; }
  void setReturnedOn(int day) { returnedOn_ = day; }

  int dueDay() const { return start_ + days_; }
  bool isOut() const { return !returnedOn_.has_value(); }
  bool overdueOn(int today) const { return isOut() && today > dueDay(); }
  int lateDays() const { return isOut() ? 0 : std::max(0, *returnedOn_ - dueDay()); }
  void markReturned(int day) { returnedOn_ = day; }
  long long chargeCents(int discountPercent) const {
    if (isOut()) return 0;
    const int used = std::max(1, *returnedOn_ - start_);
    const long long booked = std::min(used, days_) * dailyCents_;
    const long long late = std::max(0, used - days_) * dailyCents_ * 3 / 2;
    return booked - booked * discountPercent / 100 + late;
  }
  std::string describe() const {
    const std::string text = "#" + std::to_string(id_) + " " + tool_ + ", day " + std::to_string(start_) + "-" +
                             std::to_string(dueDay());
    if (isOut()) return text + ", out";
    const std::string back = text + ", returned day " + std::to_string(*returnedOn_);
    return lateDays() > 0 ? back + " (" + std::to_string(lateDays()) + " late)" : back;
  }

 private:
  int id_;
  std::string member_;
  std::string tool_;
  long long dailyCents_;
  int start_;
  int days_;
  long long depositCents_;
  std::optional<int> returnedOn_;
};

class RentalDesk {
 public:
  std::string join(const std::string& name, const std::string& tier) {
    if (tier != "basic" && tier != "plus") return "error: bad tier";
    if (members_.count(name) > 0) return "error: member exists";
    members_.emplace(name, Member(name, tier));
    return "ok";
  }

  std::string rent(const std::string& member, const std::string& tool, long long dailyCents, int start, int days,
                   long long depositCents) {
    const auto m = members_.find(member);
    if (m == members_.end()) return "error: unknown member";
    if (!canBorrow(m->second)) return "error: limit reached";
    const int id = nextId_++;
    rentals_.emplace(id, Rental(id, member, tool, dailyCents, start, days, depositCents));
    return "rental " + std::to_string(id);
  }

  std::string giveBack(int id, int day) {
    const auto it = rentals_.find(id);
    if (it == rentals_.end()) return "error: unknown rental";
    Rental& r = it->second;
    if (r.returnedOn()) return "error: already returned";
    if (day < r.start()) return "error: before start";
    r.setReturnedOn(day);
    Member& m = members_.at(r.member());
    if (day > r.start() + r.days()) m.setLateReturns(m.lateReturns() + 1);
    const long long charge = this->charge(r, m);
    const long long left = r.depositCents() - charge;
    const std::string settle = left >= 0 ? "refund " + std::to_string(left) : "owes " + std::to_string(-left);
    return "rental " + std::to_string(id) + ": charge " + std::to_string(charge) + ", " + settle;
  }

  std::vector<int> overdue(int today) const {
    std::vector<int> ids;
    for (const auto& [id, r] : rentals_) {
      if (isOverdue(r, today)) ids.push_back(id);
    }
    return ids;
  }

  std::string show(int id) const {
    const auto it = rentals_.find(id);
    return it == rentals_.end() ? "error: unknown rental" : describe(it->second);
  }

  // Booked days at the daily rate (plus members get 10% off those), at least one day; each day past the
  // booking costs half as much again and is never discounted.
  long long charge(const Rental& r, const Member& m) const {
    const int used = std::max(1, *r.returnedOn() - r.start());
    const long long booked = std::min(used, r.days()) * r.dailyCents();
    const long long discount = m.tier() == "plus" ? booked * 10 / 100 : 0;
    const long long late = std::max(0, used - r.days()) * r.dailyCents() * 3 / 2;
    return booked - discount + late;
  }

  bool isOverdue(const Rental& r, int today) const {
    return !r.returnedOn() && today > r.start() + r.days();
  }

  std::string describe(const Rental& r) const {
    const int due = r.start() + r.days();
    std::string text = "#" + std::to_string(r.id()) + " " + r.tool() + ", day " + std::to_string(r.start()) + "-" +
                       std::to_string(due);
    if (!r.returnedOn()) return text + ", out";
    text += ", returned day " + std::to_string(*r.returnedOn());
    const int late = *r.returnedOn() - due;
    return late > 0 ? text + " (" + std::to_string(late) + " late)" : text;
  }

  // Basic members may hold 2 tools, plus members 4; three late returns and nobody borrows again.
  bool canBorrow(const Member& m) const {
    int active = 0;
    for (const auto& [id, r] : rentals_) {
      if (r.member() == m.name() && !r.returnedOn()) ++active;
    }
    if (m.lateReturns() >= 3) return false;
    return active < (m.tier() == "plus" ? 4 : 2);
  }

 private:
  std::map<std::string, Member> members_;
  std::map<int, Rental> rentals_;
  int nextId_ = 1;
};

// The desk console: one command per line, one answer per line.
inline std::string overdueLine(const std::vector<int>& ids) {
  if (ids.empty()) return "overdue: none";
  std::string text = "overdue:";
  for (const int id : ids) text += " " + std::to_string(id);
  return text;
}

inline std::string applyLine(RentalDesk& desk, const std::string& line) {
  std::istringstream in(line);
  std::string verb;
  in >> verb;
  if (verb == "join") {
    std::string name;
    std::string tier;
    in >> name >> tier;
    return desk.join(name, tier);
  }
  if (verb == "rent") {
    std::string member;
    std::string tool;
    long long daily = 0;
    int start = 0;
    int days = 0;
    long long deposit = 0;
    if (!(in >> member >> tool >> daily >> start >> days >> deposit) || daily < 0 || days < 1 || deposit < 0) {
      return "error: bad input";
    }
    return desk.rent(member, tool, daily, start, days, deposit);
  }
  if (verb == "return") {
    int id = 0;
    int day = 0;
    if (!(in >> id >> day)) return "error: bad input";
    return desk.giveBack(id, day);
  }
  if (verb == "overdue") {
    int today = 0;
    if (!(in >> today)) return "error: bad input";
    return overdueLine(desk.overdue(today));
  }
  if (verb == "show") {
    int id = 0;
    if (!(in >> id)) return "error: bad input";
    return desk.show(id);
  }
  return "error: unknown command";
}
