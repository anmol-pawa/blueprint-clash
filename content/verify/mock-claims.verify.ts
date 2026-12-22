import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DRIVER, judgeNative } from "@/lib/judge/native";

// The mock's review questions quote concrete behaviour ("34, 33, 33", "Bob keeps A5"). Each claim is replayed here
// against the reference design, so the debrief can never teach something the code does not do.
async function runClaims(id: string, test: string) {
  const dir = join("content", "workshop", id);
  const read = async (d: string, names: string[]) => Promise.all(names.map(async (path) => ({ path, content: await readFile(join(d, path), "utf8") })));
  const apis = (await readdir(dir)).filter((n) => /^api.*\.h$/.test(n));
  const files = [DRIVER, ...(await read(dir, apis)), ...(await read(join(dir, "reference"), await readdir(join(dir, "reference")))), { path: "claims.cpp", content: test }];
  return judgeNative(files);
}

const CLAIMS: Record<string, string> = {
  splitwise: String.raw`
#include "bp_test.h"
#include "api_storm2.h"
static std::unique_ptr<split::SimplifyingLedger> group() {
  auto l = split::makeSimplifyingLedger();
  for (const char* n : {"ann", "bob", "cat", "dan"}) l->addMember(n);
  return l;
}
TEST(Claims, OddCentIs34_33_33) {
  auto l = group();
  EXPECT_TRUE(l->addExpense("dan", 100, {"ann", "bob", "cat"}) == split::Status::Ok);
  EXPECT_EQ(l->owed("ann", "dan"), 34);
  EXPECT_EQ(l->owed("bob", "dan"), 33);
  EXPECT_EQ(l->owed("cat", "dan"), 33);
}
TEST(Claims, StrangerLastChargesNobody) {
  auto l = group();
  EXPECT_TRUE(l->addExpense("dan", 100, {"ann", "bob", "cat", "eve"}) == split::Status::UnknownMember);
  for (const char* n : {"ann", "bob", "cat", "dan"}) EXPECT_EQ(l->balance(n), 0);
}
TEST(Claims, OverPaymentTurnsTheDebtRound) {
  auto l = group();
  l->addExpense("ann", 2000, {"bob"});
  EXPECT_TRUE(l->settleUp("bob", "ann", 2500) == split::Status::Ok);
  EXPECT_EQ(l->owed("ann", "bob"), 500);
  EXPECT_EQ(l->owed("bob", "ann"), 0);
}
TEST(Claims, SimplifyMayPairStrangers) {
  auto l = group();
  l->addExpense("bob", 1000, {"ann"});
  l->addExpense("dan", 1000, {"bob"});
  const auto plan = l->simplify();
  ASSERT_EQ(plan.size(), 1u);
  EXPECT_EQ(plan[0].from, "ann");
  EXPECT_EQ(plan[0].to, "dan");
  EXPECT_EQ(l->owed("ann", "dan"), 0);
}
TEST(Claims, ARetriedExpenseChargesTwice) {
  auto l = group();
  l->addExpense("ann", 1000, {"bob"});
  l->addExpense("ann", 1000, {"bob"});
  EXPECT_EQ(l->owed("bob", "ann"), 2000);
}`,
  "ticket-booking": String.raw`
#include "bp_test.h"
#include "api_storm2.h"
struct FakeClock : tix::Clock {
  long long t = 0;
  long long now() const override { return t; }
};
TEST(Claims, LastLiveTickConfirms) {
  auto c = std::make_shared<FakeClock>();
  auto b = tix::makeBooking(c, 10);
  b->addShow("s", 2, 5);
  const auto h = b->hold("s", "ann", {"A5"});
  c->t = 9;
  EXPECT_TRUE(b->seatState("s", "A5") == tix::SeatState::Held);
  EXPECT_TRUE(b->confirm(h.id, "ann") == tix::Status::Ok);
}
TEST(Claims, ExpiryTickRefusesAndFreesTogether) {
  auto c = std::make_shared<FakeClock>();
  auto b = tix::makeBooking(c, 10);
  b->addShow("s", 2, 5);
  const auto h = b->hold("s", "ann", {"A5"});
  c->t = 10;
  EXPECT_TRUE(b->confirm(h.id, "ann") == tix::Status::HoldExpired);
  EXPECT_TRUE(b->seatState("s", "A5") == tix::SeatState::Available);
  EXPECT_TRUE(b->hold("s", "bob", {"A5"}).status == tix::Status::Ok);
}
TEST(Claims, LateConfirmLeavesBobsHoldAlone) {
  auto c = std::make_shared<FakeClock>();
  auto b = tix::makeBooking(c, 10);
  b->addShow("s", 2, 5);
  const auto ann = b->hold("s", "ann", {"A5"});
  c->t = 10;
  const auto bob = b->hold("s", "bob", {"A5"});
  c->t = 11;
  EXPECT_TRUE(b->confirm(ann.id, "ann") == tix::Status::HoldExpired);
  EXPECT_TRUE(b->confirm(bob.id, "bob") == tix::Status::Ok);
}`,
  "logger-framework": String.raw`
#include "bp_test.h"
#include "api_storm2.h"
#include "handlers.h"
#include <vector>
using Lines = std::vector<std::string>;
struct Rec : logx::Sink {
  std::shared_ptr<Lines> out;
  explicit Rec(std::shared_ptr<Lines> o) : out(std::move(o)) {}
  void write(const std::string& l) override { out->push_back(l); }
};
static std::unique_ptr<Handler> writer(std::shared_ptr<Lines> o) { return std::make_unique<SinkWriter>(std::make_unique<Rec>(o)); }
TEST(Claims, OrderOfFilterAndCollapserMatters) {
  auto a = std::make_shared<Lines>();
  auto b = std::make_shared<Lines>();
  MinLevelFilter right(logx::Level::Error, std::make_unique<RepeatCollapser>(writer(a)));
  RepeatCollapser swapped(std::make_unique<MinLevelFilter>(logx::Level::Error, writer(b)));
  for (Handler* h : {static_cast<Handler*>(&right), static_cast<Handler*>(&swapped)}) {
    h->handle(logx::Level::Error, "X");
    h->handle(logx::Level::Debug, "Y");
    h->handle(logx::Level::Error, "X");
  }
  EXPECT_TRUE(*a == Lines({"X"}));
  EXPECT_TRUE(*b == Lines({"X", "X"}));
}
TEST(Claims, NearestCategoryWinsAndPrefixesDoNot) {
  auto out = std::make_shared<Lines>();
  auto l = logx::makeCategoryLogger();
  l->addSink(std::make_unique<Rec>(out), logx::Level::Debug);
  l->setCategoryLevel("db", logx::Level::Warn);
  l->setCategoryLevel("db.pool", logx::Level::Debug);
  l->log(logx::Level::Info, "db.pool.conn", "a");
  l->log(logx::Level::Info, "dbx", "b");
  l->log(logx::Level::Info, "db.other", "c");
  EXPECT_EQ(out->size(), 2u);
}
TEST(Claims, CollapserCases) {
  auto out = std::make_shared<Lines>();
  RepeatCollapser c(writer(out));
  auto say = [&](const char* s) { c.handle(logx::Level::Info, s); };
  say("A"); say("A"); say("A"); say("B");
  EXPECT_TRUE(*out == Lines({"A", "(last message repeated 2 times)", "B"}));
  out->clear(); c.flush();
  EXPECT_TRUE(out->empty());
  say("A"); say("B"); say("A");
  EXPECT_TRUE(*out == Lines({"A", "B", "A"}));
  c.flush(); out->clear();
  say("A"); say("A"); c.flush(); c.flush(); say("A");
  EXPECT_TRUE(*out == Lines({"A", "(last message repeated 1 times)", "A"}));
}`,
  "snake-and-ladder": String.raw`
#include "bp_test.h"
#include "api_storm2.h"
#include "board.h"
#include "overshoot.h"
struct Script : snl::Dice {
  std::vector<int> r;
  std::size_t i = 0;
  explicit Script(std::vector<int> v) : r(std::move(v)) {}
  int roll() override { return r[i++]; }
};
static snl::Rules sixes() { snl::Rules r; r.sixRerolls = true; return r; }
TEST(Claims, ChainedLinksAreRefused) {
  EXPECT_FALSE(Board::acceptsLinks(20, {{2, 9}, {9, 4}}));
  EXPECT_TRUE(Board::acceptsLinks(20, {{1, 9}}));
}
TEST(Claims, ResigningOnTwoSixesDoesNotHurtTheNextPlayer) {
  auto g = snl::makeResignableGame(3, 50, {}, sixes(), std::make_unique<Script>(std::vector<int>{6, 6, 6}));
  g->takeTurn();
  g->takeTurn();
  EXPECT_EQ(g->currentPlayer(), 0);
  EXPECT_TRUE(g->resign(0));
  const auto t = g->takeTurn();
  EXPECT_EQ(t.player, 1);
  EXPECT_EQ(t.to, 6);
}
TEST(Claims, ThirdSixIsNotPlayed) {
  auto g = snl::makeResignableGame(2, 50, {}, sixes(), std::make_unique<Script>(std::vector<int>{6, 6, 6}));
  g->takeTurn(); g->takeTurn(); g->takeTurn();
  EXPECT_EQ(g->positionOf(0), 12);
  EXPECT_EQ(g->currentPlayer(), 1);
}
TEST(Claims, ATwelveNeedsABoardOfTwelveToBounce) {
  const BouncePolicy bounce;
  EXPECT_EQ(bounce.landing(5, 6, 6), 1);
  EXPECT_LT(bounce.landing(5, 12, 6), 1);
  EXPECT_LT(bounce.landing(10, 12, 11), 1);
  EXPECT_EQ(bounce.landing(11, 12, 12), 1);
}
TEST(Claims, ARepeatedCallPlaysTheNextPlayersTurn) {
  auto g = snl::makeResignableGame(2, 50, {}, snl::Rules{}, std::make_unique<Script>(std::vector<int>{3, 4}));
  EXPECT_EQ(g->takeTurn().player, 0);
  EXPECT_EQ(g->takeTurn().player, 1);
}`,
};

describe("mock review-question claims", () => {
  it.concurrent.each(Object.entries(CLAIMS))("%s: the reference behaves as the questions say", async (id, test) => {
    const r = await runClaims(id, test);
    expect(r.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(r.summary.tests.length).toBe((test.match(/\bTEST\(/g) ?? []).length);
    expect(r.verdict, JSON.stringify(r.summary.tests)).toBe("accepted");
  });
});
