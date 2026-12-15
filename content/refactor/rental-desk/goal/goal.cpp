#include <string>
#include <type_traits>
#include <utility>
#include "bp_test.h"
#include "rental.h"

namespace {
// Detects whether the desk still reaches into rentals and members to work out their rules.
template <class T, class = void>
struct DeskPricesRentals : std::false_type {};
template <class T>
struct DeskPricesRentals<T, std::void_t<decltype(std::declval<const T&>().charge(std::declval<const Rental&>(), std::declval<const Member&>()))>> : std::true_type {};

template <class T, class = void>
struct DeskDescribesRentals : std::false_type {};
template <class T>
struct DeskDescribesRentals<T, std::void_t<decltype(std::declval<const T&>().describe(std::declval<const Rental&>()))>> : std::true_type {};

template <class T, class = void>
struct DeskDatesRentals : std::false_type {};
template <class T>
struct DeskDatesRentals<T, std::void_t<decltype(std::declval<const T&>().isOverdue(std::declval<const Rental&>(), 0))>> : std::true_type {};

template <class T, class = void>
struct DeskJudgesMembers : std::false_type {};
template <class T>
struct DeskJudgesMembers<T, std::void_t<decltype(std::declval<const T&>().canBorrow(std::declval<const Member&>()))>> : std::true_type {};

// A drill from day 4, booked for 3 days (due day 7), returned on `day`.
Rental drillBackOn(int day, long long dailyCents) {
  Rental r(1, "ana", "drill", dailyCents, 4, 3, 2000);
  r.markReturned(day);
  return r;
}
}  // namespace

TEST(Goal, TheDeskNoLongerWorksOutOtherObjectsRules) {
  EXPECT_FALSE(DeskPricesRentals<RentalDesk>::value);
  EXPECT_FALSE(DeskDescribesRentals<RentalDesk>::value);
  EXPECT_FALSE(DeskDatesRentals<RentalDesk>::value);
  EXPECT_FALSE(DeskJudgesMembers<RentalDesk>::value);
}

TEST(Goal, ARentalPricesItself) {
  EXPECT_EQ(drillBackOn(4, 250).chargeCents(0), 250LL);   // same day: one day
  EXPECT_EQ(drillBackOn(6, 250).chargeCents(0), 500LL);
  EXPECT_EQ(drillBackOn(7, 250).chargeCents(10), 675LL);  // 750 less 10%
  EXPECT_EQ(drillBackOn(9, 400).chargeCents(0), 2400LL);  // 1200 booked + 2 late days at 600
  EXPECT_EQ(drillBackOn(9, 400).chargeCents(10), 2280LL); // the discount spares the late days
  EXPECT_EQ(drillBackOn(5, 333).chargeCents(25), 250LL);  // any percent, rounded down: 333 - 83
  const Rental out(2, "ana", "saw", 250, 4, 3, 0);
  EXPECT_EQ(out.chargeCents(0), 0LL);
}

TEST(Goal, ARentalKnowsItsDates) {
  Rental r(1, "ana", "drill", 250, 4, 3, 0);
  EXPECT_EQ(r.dueDay(), 7);
  EXPECT_TRUE(r.isOut());
  EXPECT_FALSE(r.overdueOn(7));
  EXPECT_TRUE(r.overdueOn(8));
  EXPECT_EQ(r.lateDays(), 0);
  r.markReturned(10);
  EXPECT_FALSE(r.isOut());
  EXPECT_FALSE(r.overdueOn(12));
  EXPECT_EQ(r.lateDays(), 3);
  EXPECT_EQ(drillBackOn(7, 250).lateDays(), 0);
}

TEST(Goal, ARentalDescribesItself) {
  EXPECT_EQ(Rental(3, "ben", "tent", 100, 1, 2, 0).describe(), std::string("#3 tent, day 1-3, out"));
  EXPECT_EQ(drillBackOn(6, 250).describe(), std::string("#1 drill, day 4-7, returned day 6"));
  EXPECT_EQ(drillBackOn(8, 250).describe(), std::string("#1 drill, day 4-7, returned day 8 (1 late)"));
}

TEST(Goal, AMemberOwnsItsDiscountAndLimit) {
  const Member basic("ben", "basic");
  EXPECT_EQ(basic.discountPercent(), 0);
  EXPECT_TRUE(basic.mayBorrow(1));
  EXPECT_FALSE(basic.mayBorrow(2));
  Member plus("ana", "plus");
  EXPECT_EQ(plus.discountPercent(), 10);
  EXPECT_TRUE(plus.mayBorrow(3));
  EXPECT_FALSE(plus.mayBorrow(4));
  plus.recordLateReturn();
  plus.recordLateReturn();
  EXPECT_TRUE(plus.mayBorrow(0));
  plus.recordLateReturn();
  EXPECT_FALSE(plus.mayBorrow(0));
  EXPECT_EQ(plus.lateReturns(), 3);
}
