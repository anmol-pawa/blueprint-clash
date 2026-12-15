#include <initializer_list>
#include <string>
#include "bp_test.h"
#include "rental.h"

namespace {
// Runs console lines and returns the last answer.
std::string run(RentalDesk& desk, std::initializer_list<const char*> lines) {
  std::string last;
  for (const char* line : lines) last = applyLine(desk, line);
  return last;
}
}  // namespace

TEST(Join, ChecksTierAndDuplicates) {
  RentalDesk d;
  EXPECT_EQ(applyLine(d, "join ana plus"), std::string("ok"));
  EXPECT_EQ(applyLine(d, "join ana basic"), std::string("error: member exists"));
  EXPECT_EQ(applyLine(d, "join ben gold"), std::string("error: bad tier"));
  EXPECT_EQ(applyLine(d, "join ben basic"), std::string("ok"));
  EXPECT_EQ(applyLine(d, "lend ben drill"), std::string("error: unknown command"));
}

TEST(Rent, NumbersRentalsAndChecksInput) {
  RentalDesk d;
  run(d, {"join ana plus"});
  EXPECT_EQ(applyLine(d, "rent cai drill 250 4 3 2000"), std::string("error: unknown member"));
  EXPECT_EQ(applyLine(d, "rent ana drill 250 4 0 2000"), std::string("error: bad input"));
  EXPECT_EQ(applyLine(d, "rent ana drill -5 4 3 2000"), std::string("error: bad input"));
  EXPECT_EQ(applyLine(d, "rent ana drill 250 4"), std::string("error: bad input"));
  EXPECT_EQ(applyLine(d, "rent ana drill 250 4 3 2000"), std::string("rental 1"));
  EXPECT_EQ(applyLine(d, "rent ana sander 300 5 2 1000"), std::string("rental 2"));
}

TEST(Rent, LimitsDependOnTierAndFreeUpOnReturn) {
  RentalDesk d;
  run(d, {"join ben basic", "join ana plus"});
  EXPECT_EQ(run(d, {"rent ben drill 250 1 3 0", "rent ben saw 250 1 3 0"}), std::string("rental 2"));
  EXPECT_EQ(applyLine(d, "rent ben ladder 100 1 3 0"), std::string("error: limit reached"));
  EXPECT_EQ(run(d, {"rent ana a 100 1 3 0", "rent ana b 100 1 3 0", "rent ana c 100 1 3 0", "rent ana d 100 1 3 0"}),
            std::string("rental 6"));
  EXPECT_EQ(applyLine(d, "rent ana e 100 1 3 0"), std::string("error: limit reached"));
  run(d, {"return 1 2"});
  EXPECT_EQ(applyLine(d, "rent ben ladder 100 2 3 0"), std::string("rental 7"));
}

TEST(Return, OnTimeRefundsTheRestOfTheDeposit) {
  RentalDesk d;
  run(d, {"join ben basic", "rent ben drill 250 4 3 2000"});
  EXPECT_EQ(applyLine(d, "return 1 6"), std::string("rental 1: charge 500, refund 1500"));
}

TEST(Return, SameDayReturnPaysOneDay) {
  RentalDesk d;
  run(d, {"join ben basic", "rent ben drill 250 4 3 2000"});
  EXPECT_EQ(applyLine(d, "return 1 4"), std::string("rental 1: charge 250, refund 1750"));
}

TEST(Return, LateDaysCostHalfAgainAndAreNotDiscounted) {
  RentalDesk d;
  run(d, {"join ana plus", "join ben basic", "rent ana saw 400 4 3 2000", "rent ben saw 400 4 3 2000"});
  // Plus: 3 booked days 1200 less 10% = 1080, 2 late days at 600 = 1200 (no discount).
  EXPECT_EQ(applyLine(d, "return 1 9"), std::string("rental 1: charge 2280, owes 280"));
  EXPECT_EQ(applyLine(d, "return 2 9"), std::string("rental 2: charge 2400, owes 400"));
  // A plus discount rounds down: 3 x 333 = 999, less 99.
  run(d, {"rent ana tent 333 1 3 1000"});
  EXPECT_EQ(applyLine(d, "return 3 4"), std::string("rental 3: charge 900, refund 100"));
}

TEST(Return, ErrorsComeInOrder) {
  RentalDesk d;
  run(d, {"join ben basic", "rent ben drill 250 4 3 2000"});
  EXPECT_EQ(applyLine(d, "return 9 6"), std::string("error: unknown rental"));
  EXPECT_EQ(applyLine(d, "return 1 3"), std::string("error: before start"));
  EXPECT_EQ(applyLine(d, "return 1"), std::string("error: bad input"));
  run(d, {"return 1 5"});
  EXPECT_EQ(applyLine(d, "return 1 2"), std::string("error: already returned"));
}

TEST(Overdue, ListsOutRentalsPastTheirDueDay) {
  RentalDesk d;
  run(d, {"join ana plus", "rent ana drill 250 4 3 0", "rent ana saw 250 2 3 0", "rent ana tent 250 1 9 0"});
  EXPECT_EQ(applyLine(d, "overdue 5"), std::string("overdue: none"));
  EXPECT_EQ(applyLine(d, "overdue 7"), std::string("overdue: 2"));  // the drill is due on day 7: not late yet
  EXPECT_EQ(applyLine(d, "overdue 8"), std::string("overdue: 1 2"));
  run(d, {"return 2 8"});
  EXPECT_EQ(applyLine(d, "overdue 11"), std::string("overdue: 1 3"));
}

TEST(Show, DescribesOutAndReturnedRentals) {
  RentalDesk d;
  run(d, {"join ana plus", "rent ana drill 250 4 3 0", "rent ana saw 250 2 3 0", "rent ana tent 250 1 2 0"});
  EXPECT_EQ(applyLine(d, "show 1"), std::string("#1 drill, day 4-7, out"));
  run(d, {"return 2 5", "return 3 6"});
  EXPECT_EQ(applyLine(d, "show 2"), std::string("#2 saw, day 2-5, returned day 5"));
  EXPECT_EQ(applyLine(d, "show 3"), std::string("#3 tent, day 1-3, returned day 6 (3 late)"));
  EXPECT_EQ(applyLine(d, "show 4"), std::string("error: unknown rental"));
}

TEST(Member, ThreeLateReturnsStopBorrowing) {
  RentalDesk d;
  run(d, {"join ana plus", "rent ana a 100 1 1 0", "rent ana b 100 1 1 0", "rent ana c 100 1 1 0"});
  run(d, {"return 1 2", "return 2 3"});  // on time, then one late
  EXPECT_EQ(applyLine(d, "rent ana d 100 3 1 0"), std::string("rental 4"));
  run(d, {"return 3 4", "return 4 9"});  // two more late: three in all
  EXPECT_EQ(applyLine(d, "rent ana e 100 9 1 0"), std::string("error: limit reached"));
}
