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
  "ride-sharing": String.raw`
#include "bp_test.h"
#include "api_storm2.h"
#include "fare_policy.h"
static std::unique_ptr<ride::DecliningRides> city(std::vector<std::pair<std::string, int>> drivers) {
  auto r = ride::makeDecliningRides();
  for (const auto& [name, x] : drivers) {
    r->registerDriver(name, {x, 0});
    r->goOnline(name);
  }
  return r;
}
TEST(Claims, DemandIsReadBeforeTheTripTakesADriver) {
  auto r = city({{"ada", 0}, {"bob", 0}});
  EXPECT_EQ(r->requestRide("ann", {0, 0}, {4, 0}).fare, 810);
  EXPECT_EQ(r->requestRide("cem", {0, 0}, {4, 0}).fare, 1215);
}
TEST(Claims, MultiplierEdges) {
  EXPECT_EQ(SurgeFare::multiplierPercent(Demand{100, 49}), 100);
  EXPECT_EQ(SurgeFare::multiplierPercent(Demand{100, 50}), 150);
  EXPECT_EQ(SurgeFare::multiplierPercent(Demand{100, 79}), 150);
  EXPECT_EQ(SurgeFare::multiplierPercent(Demand{100, 80}), 200);
  EXPECT_EQ(SurgeFare::multiplierPercent(Demand{5, 4}), 200);
  EXPECT_EQ(SurgeFare::multiplierPercent(Demand{0, 0}), 100);
}
TEST(Claims, TheDeclinerMayTakeTheNextTripButNotThisOne) {
  auto r = city({{"ada", 9}, {"bob", 0}});
  const auto first = r->requestRide("ann", {0, 0}, {4, 0});
  EXPECT_EQ(first.driver, "bob");
  EXPECT_EQ(r->decline(first.trip, "bob").driver, "ada");
  const auto second = r->requestRide("cem", {0, 0}, {4, 0});
  EXPECT_EQ(second.driver, "bob");
  EXPECT_TRUE(r->decline(first.trip, "ada").status == ride::Status::NoDriverAvailable);
}
TEST(Claims, NearestFirstRefusesARiderThatAnotherPairingServes) {
  auto r = city({{"ada", 12}, {"bob", 3}});
  EXPECT_EQ(r->requestRide("ann", {4, 0}, {4, 5}).driver, "bob");
  EXPECT_TRUE(r->requestRide("cem", {0, 0}, {0, 5}).status == ride::Status::NoDriverAvailable);
  EXPECT_LE(Grid::blocksBetween({12, 0}, {4, 0}), ride::kMaxPickupDistance);
  EXPECT_LE(Grid::blocksBetween({3, 0}, {0, 0}), ride::kMaxPickupDistance);
}`,
  "food-delivery": String.raw`
#include "bp_test.h"
#include "api_storm2.h"
static std::unique_ptr<food::PromoFood> town(int slots = 5) {
  auto f = food::makeBusyKitchens({food::Promo{"HALF", food::PromoKind::PercentOff, 50, 0}}, slots);
  f->addRestaurant("wok", {{"rice", 2000}});
  return f;
}
TEST(Claims, TheFeeIsAQuarterOfTheDiscountedFood) {
  auto f = town();
  const auto a = f->placeWithCode("ann", "wok", {{"rice", 1}}, "HALF");
  EXPECT_EQ(a.total, 1299);
  f->accept(a.order, "wok");
  EXPECT_EQ(f->cancel(a.order, "ann").fee, 250);
  const auto b = f->placeWithCode("ann", "wok", {{"rice", 1}}, "HALF");
  f->accept(b.order, "wok");
  f->ready(b.order, "wok");
  EXPECT_EQ(f->cancel(b.order, "ann").fee, 1000);
}
TEST(Claims, ListenersHearReadyBeforeACourierIsAssigned) {
  auto f = town();
  f->registerCourier("ada");
  std::string seen = "?";
  f->subscribe([&](food::OrderId id, food::OrderState, food::OrderState to) {
    if (to == food::OrderState::Ready) seen = f->order(id).courier;
  });
  const auto a = f->place("ann", "wok", {{"rice", 1}});
  f->accept(a.order, "wok");
  f->ready(a.order, "wok");
  EXPECT_EQ(seen, "");
  EXPECT_EQ(f->order(a.order).courier, "ada");
}
TEST(Claims, ACancelFromInsideAListenerStrandsACourier) {
  auto f = town();
  f->registerCourier("ada");
  bool armed = true;
  food::Status nested = food::Status::InvalidState;
  f->subscribe([&](food::OrderId id, food::OrderState, food::OrderState to) {
    if (armed && to == food::OrderState::Ready) { armed = false; nested = f->cancel(id, "ann").status; }
  });
  const auto a = f->place("ann", "wok", {{"rice", 1}});
  f->accept(a.order, "wok");
  f->ready(a.order, "wok");
  EXPECT_TRUE(nested == food::Status::Ok);
  EXPECT_TRUE(f->order(a.order).state == food::OrderState::Cancelled);
  EXPECT_EQ(f->order(a.order).courier, "ada");
  EXPECT_TRUE(f->pickUp(a.order, "ada") == food::Status::InvalidState);
  EXPECT_TRUE(f->deliver(a.order, "ada") == food::Status::InvalidState);
  const auto b = f->place("bea", "wok", {{"rice", 1}});
  f->accept(b.order, "wok");
  f->ready(b.order, "wok");
  EXPECT_EQ(f->order(b.order).courier, "");
}
TEST(Claims, AThrowingListenerLeavesAReadyOrderWithoutACourier) {
  auto f = town();
  f->registerCourier("ada");
  f->subscribe([](food::OrderId, food::OrderState, food::OrderState to) { if (to == food::OrderState::Ready) throw 1; });
  const auto a = f->place("ann", "wok", {{"rice", 1}});
  f->accept(a.order, "wok");
  bool threw = false;
  try { f->ready(a.order, "wok"); } catch (int) { threw = true; }
  EXPECT_TRUE(threw);
  EXPECT_TRUE(f->order(a.order).state == food::OrderState::Ready);
  EXPECT_EQ(f->order(a.order).courier, "");
}
TEST(Claims, EveryExitFromAcceptedFreesExactlyOnePlace) {
  auto f = town(1);
  auto order = [&] { return f->place("ann", "wok", {{"rice", 1}}).order; };
  const auto a = order(), b = order(), c = order(), d = order();
  EXPECT_TRUE(f->accept(a, "wok") == food::Status::Ok);
  EXPECT_TRUE(f->accept(b, "wok") == food::Status::KitchenFull);
  f->ready(a, "wok");
  EXPECT_TRUE(f->accept(b, "wok") == food::Status::Ok);
  f->cancel(a, "ann");
  EXPECT_TRUE(f->accept(c, "wok") == food::Status::KitchenFull);
  f->cancel(b, "ann");
  EXPECT_TRUE(f->accept(c, "wok") == food::Status::Ok);
  EXPECT_TRUE(f->accept(d, "wok") == food::Status::KitchenFull);
}
TEST(Claims, OnAQuietDayAdaGetsEveryOrder) {
  auto f = town();
  f->registerCourier("bob");
  f->registerCourier("ada");
  for (int i = 0; i < 5; ++i) {
    const auto o = f->place("ann", "wok", {{"rice", 1}}).order;
    f->accept(o, "wok");
    f->ready(o, "wok");
    EXPECT_EQ(f->order(o).courier, "ada");
    f->pickUp(o, "ada");
    f->deliver(o, "ada");
  }
}`,
  "hotel-booking": String.raw`
#include "bp_test.h"
#include "api_storm2.h"
#include <random>
struct Day : hotel::Clock {
  long long t = 0;
  long long today() const override { return t; }
};
static std::unique_ptr<hotel::RefundingHotel> inn(std::shared_ptr<Day> day, int rooms, std::vector<hotel::RefundTier> tiers = {}) {
  auto h = hotel::makeRefundingHotel(day, std::move(tiers));
  h->addRoomType("single", rooms, 10000);
  return h;
}
TEST(Claims, TheRefundUsesTheBookedTotal) {
  auto h = inn(std::make_shared<Day>(), 1, {{0, 50}});
  const auto b = h->book("ann", "single", 10, 12);
  EXPECT_EQ(b.total, 20000);
  h->addSeason("single", 0, 100, 30000);
  EXPECT_EQ(*h->quote("single", 10, 12), 60000);
  EXPECT_EQ(h->cancelWithRefund(b.id, "ann").refund, 10000);
}
TEST(Claims, ThreeStaysInTwoRoomsAsInTheExample) {
  auto h = inn(std::make_shared<Day>(), 2);
  EXPECT_TRUE(h->book("ann", "single", 1, 3).status == hotel::Status::Ok);
  EXPECT_TRUE(h->book("bob", "single", 3, 5).status == hotel::Status::Ok);
  EXPECT_TRUE(h->book("cem", "single", 1, 5).status == hotel::Status::Ok);
}
TEST(Claims, ARoomChosenAtCheckInIsAlwaysFreeForTheWholeStay) {
  std::mt19937 rng(7);
  for (int round = 0; round < 300; ++round) {
    const int rooms = 1 + static_cast<int>(rng() % 4);
    auto h = inn(std::make_shared<Day>(), rooms);
    std::vector<std::pair<int, int>> stays;
    for (int i = 0; i < 40; ++i) {
      const int from = static_cast<int>(rng() % 20), to = from + 1 + static_cast<int>(rng() % 6);
      if (h->book("g", "single", from, to).status == hotel::Status::Ok) stays.push_back({from, to});
    }
    std::vector<int> freeFrom(rooms, 0);
    for (int day = 0; day < 20; ++day) {
      for (const auto& [from, to] : stays) {
        if (from != day) continue;
        std::vector<int> open;
        for (int r = 0; r < rooms; ++r) if (freeFrom[r] <= day) open.push_back(r);
        ASSERT_TRUE(!open.empty());
        freeFrom[open[rng() % open.size()]] = to;
      }
    }
  }
}
TEST(Claims, TheThreeOverlapTests) {
  auto h = inn(std::make_shared<Day>(), 1);
  EXPECT_TRUE(h->book("ann", "single", 10, 12).status == hotel::Status::Ok);
  EXPECT_TRUE(h->book("bob", "single", 12, 14).status == hotel::Status::Ok);
  auto mid = inn(std::make_shared<Day>(), 1);
  mid->book("ann", "single", 11, 12);
  EXPECT_TRUE(mid->book("bob", "single", 10, 13).status == hotel::Status::SoldOut);
  EXPECT_EQ(mid->available("single", 10, 11), 1);
  EXPECT_EQ(mid->available("single", 12, 13), 1);
  auto two = inn(std::make_shared<Day>(), 2);
  const auto a = two->book("ann", "single", 5, 6);
  two->book("bob", "single", 5, 6);
  two->cancel(a.id, "ann");
  EXPECT_EQ(two->available("single", 5, 6), 1);
}
TEST(Claims, TodayIsAllowedAndYesterdayIsNot) {
  auto day = std::make_shared<Day>();
  day->t = 5;
  auto h = inn(day, 1);
  EXPECT_TRUE(h->book("ann", "single", 4, 6).status == hotel::Status::InPast);
  EXPECT_TRUE(h->book("ann", "single", 5, 6).status == hotel::Status::Ok);
}
TEST(Claims, OneDayLaterTheFullRefundIsGone) {
  for (const long long today : {3LL, 4LL}) {
    auto day = std::make_shared<Day>();
    auto h = inn(day, 1, {{7, 100}});
    const auto b = h->book("ann", "single", 10, 12);
    day->t = today;
    EXPECT_EQ(h->cancelWithRefund(b.id, "ann").refund, today == 3 ? 20000 : 0);
  }
}`,
  "shopping-cart": String.raw`
#include "bp_test.h"
#include "api_storm2.h"
#include <random>
using Kind = cart::CouponRule::Kind;
static std::unique_ptr<cart::StackingShop> shop() {
  auto s = cart::makeStackingShop();
  s->addProduct("lamp", 10000, 1000);
  s->addProduct("pen", 700, 1000);
  s->addProduct("gum", 99, 1000);
  s->addStackableCoupon("TEN", {Kind::PercentOffCart, 10, 0, ""});
  s->addStackableCoupon("FIVER", {Kind::AmountOffCart, 500, 0, ""});
  s->addStackableCoupon("TENNER", {Kind::AmountOffCart, 1000, 0, ""});
  s->addStackableCoupon("FIFTEEN", {Kind::PercentOffCart, 15, 0, ""});
  s->addStackableCoupon("MIN", {Kind::AmountOffCart, 100, 10000, ""});
  s->addStackableCoupon("PENS", {Kind::PercentOffSku, 40, 0, "pen"});
  return s;
}
TEST(Claims, TheOrderOfAttachingDecides) {
  auto s = shop();
  s->addToCart("ann", "lamp", 1);
  s->applyCoupon("ann", "TEN");
  s->applyCoupon("ann", "FIVER");
  EXPECT_EQ(s->total("ann"), 8500);
  s->clearCoupons("ann");
  s->applyCoupon("ann", "FIVER");
  s->applyCoupon("ann", "TEN");
  EXPECT_EQ(s->total("ann"), 8550);
}
TEST(Claims, EdgesOfThePrice) {
  auto s = shop();
  s->addToCart("ann", "pen", 1);
  s->applyCoupon("ann", "TENNER");
  EXPECT_EQ(s->total("ann"), 0);
  s->addToCart("bob", "gum", 1);
  s->applyCoupon("bob", "FIFTEEN");
  EXPECT_EQ(s->total("bob"), 99 - 14);
  s->addToCart("cem", "lamp", 1);
  s->applyCoupon("cem", "MIN");
  EXPECT_EQ(s->total("cem"), 9900);
}
TEST(Claims, ARetryAfterALostReplySaysEmptyCart) {
  auto s = shop();
  s->addToCart("ann", "lamp", 1);
  EXPECT_TRUE(s->checkout("ann").status == cart::Status::Ok);
  EXPECT_TRUE(s->checkout("ann").status == cart::Status::EmptyCart);
  s->addToCart("ann", "pen", 1);
  EXPECT_TRUE(s->checkout("ann").status == cart::Status::Ok);
  EXPECT_EQ(*s->stock("pen"), 999);
}
TEST(Claims, TheTotalStaysInRangeAndIsWhatCheckoutCharges) {
  auto s = shop();
  std::mt19937 rng(11);
  const std::vector<std::string> skus = {"lamp", "pen", "gum"};
  const std::vector<std::string> codes = {"TEN", "FIVER", "TENNER", "FIFTEEN", "MIN", "PENS"};
  for (int i = 0; i < 300; ++i) {
    for (const auto& sku : skus) if (rng() % 2) s->addToCart("ann", sku, 1 + static_cast<int>(rng() % 3));
    s->addToCart("ann", "gum", 1);
    for (int k = 0; k < 4; ++k) s->applyCoupon("ann", codes[rng() % codes.size()]);
    const auto shown = s->total("ann");
    EXPECT_GE(shown, 0);
    EXPECT_LE(shown, s->subtotal("ann"));
    const auto paid = s->checkout("ann");
    if (paid.status != cart::Status::Ok) break;
    EXPECT_EQ(paid.total, shown);
  }
}
TEST(Claims, ARegisteredCodeCannotBeChanged) {
  auto s = shop();
  EXPECT_FALSE(s->addCoupon("TEN", {Kind::PercentOffCart, 5, 0, ""}));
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
