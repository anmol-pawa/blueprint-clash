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
//
// Each rule lives with the data it reads: a Rental prices, dates and describes itself, a Member knows its
// discount and its borrowing limit, and the desk only finds records, counts and wires the answers together.

class Member {
 public:
  Member(std::string name, std::string tier) : name_(std::move(name)), tier_(std::move(tier)) {}
  const std::string& name() const { return name_; }
  int lateReturns() const { return lateReturns_; }

  int discountPercent() const { return isPlus() ? kPlusDiscountPercent : 0; }

  // Basic members may hold 2 tools, plus members 4; three late returns and nobody borrows again.
  bool mayBorrow(int activeRentals) const {
    if (lateReturns_ >= kMaxLateReturns) return false;
    return activeRentals < (isPlus() ? kPlusLimit : kBasicLimit);
  }

  void recordLateReturn() { ++lateReturns_; }

 private:
  static constexpr int kPlusDiscountPercent = 10;
  static constexpr int kMaxLateReturns = 3;
  static constexpr int kBasicLimit = 2;
  static constexpr int kPlusLimit = 4;

  bool isPlus() const { return tier_ == "plus"; }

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
  long long depositCents() const { return depositCents_; }
  int start() const { return start_; }

  int dueDay() const { return start_ + days_; }
  bool isOut() const { return !returnedOn_.has_value(); }
  bool overdueOn(int today) const { return isOut() && today > dueDay(); }
  // Days past the due day; 0 while the tool is out or when it came back on time.
  int lateDays() const { return isOut() ? 0 : std::max(0, *returnedOn_ - dueDay()); }

  void markReturned(int day) { returnedOn_ = day; }

  // Booked days at the daily rate less the member's discount, at least one day; each day past the booking
  // costs half as much again and is never discounted. 0 while the tool is out.
  long long chargeCents(int discountPercent) const {
    if (isOut()) return 0;
    const int used = std::max(1, *returnedOn_ - start_);
    const long long booked = std::min(used, days_) * dailyCents_;
    const long long late = std::max(0, used - days_) * dailyCents_ * kLateNumerator / kLateDenominator;
    const long long total = booked + late;
    return total - total * discountPercent / kPercent;
  }

  std::string describe() const {
    const std::string text = "#" + std::to_string(id_) + " " + tool_ + ", day " + std::to_string(start_) + "-" +
                             std::to_string(dueDay());
    if (isOut()) return text + ", out";
    const std::string back = text + ", returned day " + std::to_string(*returnedOn_);
    return lateDays() > 0 ? back + " (" + std::to_string(lateDays()) + " late)" : back;
  }

 private:
  static constexpr long long kLateNumerator = 3;  // a late day costs 3/2 of the daily rate
  static constexpr long long kLateDenominator = 2;
  static constexpr long long kPercent = 100;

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
    if (!m->second.mayBorrow(activeRentals(member))) return "error: limit reached";
    const int id = nextId_++;
    rentals_.emplace(id, Rental(id, member, tool, dailyCents, start, days, depositCents));
    return "rental " + std::to_string(id);
  }

  std::string giveBack(int id, int day) {
    const auto it = rentals_.find(id);
    if (it == rentals_.end()) return "error: unknown rental";
    Rental& rental = it->second;
    if (!rental.isOut()) return "error: already returned";
    if (day < rental.start()) return "error: before start";
    rental.markReturned(day);
    Member& member = members_.at(rental.member());
    if (rental.lateDays() > 0) member.recordLateReturn();
    const long long charge = rental.chargeCents(member.discountPercent());
    const long long left = rental.depositCents() - charge;
    const std::string settle = left >= 0 ? "refund " + std::to_string(left) : "owes " + std::to_string(-left);
    return "rental " + std::to_string(id) + ": charge " + std::to_string(charge) + ", " + settle;
  }

  std::vector<int> overdue(int today) const {
    std::vector<int> ids;
    for (const auto& [id, rental] : rentals_) {
      if (rental.overdueOn(today)) ids.push_back(id);
    }
    return ids;
  }

  std::string show(int id) const {
    const auto it = rentals_.find(id);
    return it == rentals_.end() ? "error: unknown rental" : it->second.describe();
  }

 private:
  int activeRentals(const std::string& member) const {
    return static_cast<int>(std::count_if(rentals_.begin(), rentals_.end(), [&member](const auto& entry) {
      return entry.second.member() == member && entry.second.isOut();
    }));
  }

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
