#include <initializer_list>
#include <string>
#include "bp_test.h"
#include "stock.h"

namespace {
// Runs console lines and returns the last answer.
std::string run(Shop& shop, std::initializer_list<const char*> lines) {
  std::string last;
  for (const char* line : lines) last = applyLine(shop, line);
  return last;
}
}  // namespace

TEST(Console, ChecksInput) {
  Shop s;
  EXPECT_EQ(applyLine(s, "receive bolt"), std::string("error: bad input"));
  EXPECT_EQ(applyLine(s, "receive bolt 0"), std::string("error: bad input"));
  EXPECT_EQ(applyLine(s, "pick bolt -2"), std::string("error: bad input"));
  EXPECT_EQ(applyLine(s, "threshold bolt -1"), std::string("error: bad input"));
  EXPECT_EQ(applyLine(s, "threshold bolt 0"), std::string("ok"));
  EXPECT_EQ(applyLine(s, "level"), std::string("error: bad input"));
  EXPECT_EQ(applyLine(s, "count bolt"), std::string("error: unknown command"));
  EXPECT_EQ(applyLine(s, "audit"), std::string("audit: none"));
}

TEST(Stock, ReceivesAndPicks) {
  Shop s;
  EXPECT_EQ(applyLine(s, "level bolt"), std::string("bolt 0"));
  EXPECT_EQ(applyLine(s, "receive bolt 10"), std::string("bolt 10"));
  EXPECT_EQ(applyLine(s, "pick bolt 4"), std::string("bolt 6"));
  EXPECT_EQ(applyLine(s, "pick bolt 7"), std::string("error: only 6 bolt"));
  EXPECT_EQ(applyLine(s, "level bolt"), std::string("bolt 6"));
}

TEST(Audit, RecordsEveryChangeInOrder) {
  Shop s;
  run(s, {"receive bolt 10", "receive nut 5", "pick bolt 4", "pick bolt 9"});
  EXPECT_EQ(applyLine(s, "audit"), std::string("audit: bolt 0->10, nut 0->5, bolt 10->6"));
}

TEST(Alerts, LowIsPostedOnceWhenCrossing) {
  Shop s;
  run(s, {"threshold bolt 5", "receive bolt 10", "pick bolt 4"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: none"));
  run(s, {"pick bolt 1", "pick bolt 2", "pick bolt 1"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: LOW bolt 5"));
  EXPECT_EQ(applyLine(s, "pending"), std::string("pending: bolt"));
}

TEST(Alerts, RunningOutIsNotAlsoLow) {
  Shop s;
  run(s, {"threshold nut 3", "receive nut 8", "pick nut 8"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: OUT nut"));
  run(s, {"receive washer 2", "pick washer 1", "pick washer 1"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: OUT nut | OUT washer"));
  EXPECT_EQ(applyLine(s, "pending"), std::string("pending: nut washer"));
}

TEST(Alerts, LowThenOutRequestsOnce) {
  Shop s;
  run(s, {"threshold bolt 4", "receive bolt 6", "pick bolt 3", "pick bolt 3"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: LOW bolt 3 | OUT bolt"));
  EXPECT_EQ(applyLine(s, "pending"), std::string("pending: bolt"));
}

TEST(Restock, BackAboveTheThresholdCancelsTheReorder) {
  Shop s;
  run(s, {"threshold bolt 4", "threshold nut 2", "receive bolt 6", "receive nut 6", "pick bolt 3", "pick nut 5"});
  EXPECT_EQ(applyLine(s, "pending"), std::string("pending: bolt nut"));
  run(s, {"receive bolt 1"});
  EXPECT_EQ(applyLine(s, "pending"), std::string("pending: bolt nut"));  // 4 is still at the threshold
  run(s, {"receive bolt 1"});
  EXPECT_EQ(applyLine(s, "pending"), std::string("pending: nut"));
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: LOW bolt 3 | LOW nut 1 | BACK bolt"));
}

TEST(Restock, FromEmptyWithNoThresholdIsBack) {
  Shop s;
  run(s, {"receive pin 1", "pick pin 1", "receive pin 3"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: OUT pin | BACK pin"));
  EXPECT_EQ(applyLine(s, "pending"), std::string("pending: none"));
}

TEST(Mute, SilencesTheBoardButNotThePlanner) {
  Shop s;
  run(s, {"threshold bolt 2", "receive bolt 5", "mute", "pick bolt 3", "pick bolt 2"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: none"));
  EXPECT_EQ(applyLine(s, "pending"), std::string("pending: bolt"));
  EXPECT_EQ(applyLine(s, "unmute"), std::string("ok"));
  run(s, {"receive bolt 4"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: BACK bolt"));
  EXPECT_EQ(applyLine(s, "audit"), std::string("audit: bolt 0->5, bolt 5->2, bolt 2->0, bolt 0->4"));
}

TEST(Mute, UnmutingTwiceStillPostsOnce) {
  Shop s;
  run(s, {"mute", "mute", "unmute", "unmute", "receive pin 1", "pick pin 1"});
  EXPECT_EQ(applyLine(s, "alerts"), std::string("alerts: OUT pin"));
}
