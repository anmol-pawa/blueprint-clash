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
  "tic-tac-toe": String.raw`
#include "bp_test.h"
#include "api_storm2.h"
#include "game_config.h"
#include <random>
#include <vector>
TEST(Claims, TheLastCellCanWinInsteadOfDraw) {
  auto g = ttt::makeGame();
  const int moves[9][2] = {{0, 0}, {0, 1}, {0, 2}, {1, 0}, {1, 1}, {1, 2}, {2, 1}, {2, 0}, {2, 2}};
  for (const auto& m : moves) EXPECT_TRUE(g->play(m[0], m[1]) == ttt::Status::Ok);
  EXPECT_EQ(g->movesPlayed(), 9);
  EXPECT_TRUE(g->outcome() == ttt::Outcome::Won);
  EXPECT_EQ(g->winner(), 'X');
}
TEST(Claims, SixInARowWinsAGameOfFive) {
  auto g = ttt::makeConfigurableGame(15, 15, 5);
  const int xs[6] = {0, 1, 2, 4, 5, 3};
  for (int i = 0; i < 6; ++i) {
    EXPECT_TRUE(g->outcome() == ttt::Outcome::InProgress);
    g->play(7, xs[i]);
    if (i < 5) g->play(0, 2 * i);
  }
  EXPECT_TRUE(g->outcome() == ttt::Outcome::Won);
}
TEST(Claims, UndoOfAWinGivesTheWinnerTheMoveBack) {
  auto g = ttt::makeUndoableGame(3, 3, 3);
  g->play(0, 0); g->play(1, 0); g->play(0, 1); g->play(1, 1); g->play(0, 2);
  EXPECT_EQ(g->winner(), 'X');
  EXPECT_EQ(g->nextPlayer(), '\0');
  EXPECT_TRUE(g->undo());
  EXPECT_EQ(g->nextPlayer(), 'X');
  EXPECT_EQ(g->winner(), '\0');
  EXPECT_EQ(g->movesPlayed(), 4);
}
TEST(Claims, AHugeBoardIsAccepted) {
  EXPECT_TRUE(GameConfig(100000, 100000, 5).valid());
}
TEST(Claims, ARetriedMoveLooksLikeAMistake) {
  auto g = ttt::makeGame();
  g->play(0, 0);
  EXPECT_TRUE(g->play(0, 0) == ttt::Status::CellTaken);
  g->play(1, 0); g->play(0, 1); g->play(1, 1);
  EXPECT_TRUE(g->play(0, 2) == ttt::Status::Ok);
  EXPECT_TRUE(g->play(0, 2) == ttt::Status::GameOver);
}
static bool scanFinds(const ttt::UndoableGame& g, char mark) {
  const int dirs[4][2] = {{0, 1}, {1, 0}, {1, 1}, {1, -1}};
  for (int r = 0; r < g.rows(); ++r)
    for (int c = 0; c < g.cols(); ++c)
      for (const auto& d : dirs) {
        int n = 0;
        while (n < g.winLength() && g.cellAt(r + n * d[0], c + n * d[1]) == mark) ++n;
        if (n == g.winLength()) return true;
      }
  return false;
}
TEST(Claims, AFullScanAgreesOnRandomGames) {
  std::mt19937 rng(5);
  int wins = 0, draws = 0;
  for (int i = 0; i < 400; ++i) {
    const int rows = 1 + static_cast<int>(rng() % 6), cols = 1 + static_cast<int>(rng() % 6);
    auto g = ttt::makeUndoableGame(rows, cols, 1 + static_cast<int>(rng() % std::max(rows, cols)));
    while (g->outcome() == ttt::Outcome::InProgress) {
      const char mark = g->nextPlayer();
      if (g->play(static_cast<int>(rng() % rows), static_cast<int>(rng() % cols)) != ttt::Status::Ok) continue;
      EXPECT_EQ(g->outcome() == ttt::Outcome::Won, scanFinds(*g, mark));
    }
    if (g->outcome() == ttt::Outcome::Won) ++wins; else ++draws;
  }
  EXPECT_GT(wins, 50);
  EXPECT_GT(draws, 50);
}
TEST(Claims, ADeadPositionIsStillInProgress) {
  // X O X / X O O / O X .   One cell left and it completes nothing for X.
  auto g = ttt::makeGame();
  const int moves[8][2] = {{0, 0}, {0, 1}, {0, 2}, {1, 1}, {1, 0}, {1, 2}, {2, 1}, {2, 0}};
  for (const auto& m : moves) g->play(m[0], m[1]);
  EXPECT_TRUE(g->outcome() == ttt::Outcome::InProgress);
  g->play(2, 2);
  EXPECT_TRUE(g->outcome() == ttt::Outcome::Draw);
}`,
  chess: String.raw`
#include "bp_test.h"
#include "game_impl.h"
#include <algorithm>
#include <type_traits>
using Rows = std::vector<std::string>;
static bool canGo(const chess::Game& g, const std::string& from, const std::string& to) {
  const auto all = g.legalMoves(from);
  return std::find(all.begin(), all.end(), to) != all.end();
}
TEST(Claims, ARecapturedCornerDoesNotBringTheRightBack) {
  const Rows before = {"r...k..r", "........", "......N.", "........", "........", ".......r", "........", "...K...."};
  auto g = chess::makeFullGameFrom(before, chess::Color::White);
  ASSERT_TRUE(g != nullptr);
  EXPECT_TRUE(g->move("g6", "h8") == chess::Status::Ok);
  EXPECT_TRUE(g->move("h3", "h8") == chess::Status::Ok);
  EXPECT_TRUE(g->move("d1", "d2") == chess::Status::Ok);
  EXPECT_FALSE(canGo(*g, "e8", "g8"));
  EXPECT_TRUE(canGo(*g, "e8", "c8"));
  // The same squares typed in as rows: the parser assumes a rook that never moved.
  auto loaded = chess::makeFullGameFrom({"r...k..r", "........", "........", "........", "........", "........", "...K....", "........"}, chess::Color::Black);
  ASSERT_TRUE(loaded != nullptr);
  EXPECT_TRUE(canGo(*loaded, "e8", "g8"));
}
TEST(Claims, APawnBecomesAQueenWhenNobodyAsks) {
  const Rows rows = {"........", "P......k", "........", "........", "........", "........", "........", "K......."};
  auto g = chess::makeGameFrom(rows, chess::Color::White);
  EXPECT_TRUE(g->move("a7", "a8", chess::Kind::King) == chess::Status::InvalidPromotion);
  EXPECT_TRUE(g->move("a7", "a8") == chess::Status::Ok);
  chess::Piece p{chess::Color::Black, chess::Kind::Pawn};
  g->pieceAt("a8", p);
  EXPECT_TRUE(p.kind == chess::Kind::Queen);
}
TEST(Claims, TwoBareKingsAreOngoing) {
  auto g = chess::makeFullGameFrom({"k.......", "........", "........", "........", "........", "........", "........", "K......."}, chess::Color::White);
  EXPECT_TRUE(g->outcome() == chess::Outcome::Ongoing);
}
TEST(Claims, RepetitionIsNotNoticed) {
  auto g = chess::makeFullGame();
  for (int i = 0; i < 6; ++i) {
    g->move("g1", "f3"); g->move("g8", "f6"); g->move("f3", "g1"); g->move("f6", "g8");
  }
  EXPECT_TRUE(g->outcome() == chess::Outcome::Ongoing);
}
TEST(Claims, TheSkippedSquareIsStoredEvenWhenNobodyCanCapture) {
  RuleBook rules(Rules::Full);
  CheckDetector detector(rules.pieces());
  MoveApplier applier(rules);
  Position start;
  ASSERT_TRUE(PositionParser(detector).parse(PositionParser::startRows(), chess::Color::White, start));
  applier.apply(start, Move{Square::parse("e2"), Square::parse("e4"), chess::Kind::Pawn, MoveKind::DoublePush});
  EXPECT_TRUE(start.enPassant == Square::parse("e3"));
}
TEST(Claims, AGameCanBeMovedButNotCopied) {
  EXPECT_FALSE(std::is_copy_constructible<GameImpl>::value);
  EXPECT_TRUE(std::is_move_constructible<GameImpl>::value);
}
struct Count { long nodes = 0, castles = 0, passant = 0, promotions = 0, doubles = 0; };
static void perft(const MoveGenerator& gen, const MoveApplier& applier, const Position& p, int depth, Count& c) {
  std::vector<Move> moves;
  for (const Square& from : p.board.squaresOf(p.turn)) gen.legalFrom(p, from, moves);
  for (const Move& m : moves) {
    if (depth == 1) {
      ++c.nodes;
      c.castles += m.kind == MoveKind::Castle;
      c.passant += m.kind == MoveKind::EnPassant;
      c.promotions += promotes(m);
      c.doubles += m.kind == MoveKind::DoublePush;
      continue;
    }
    Position next = p;
    applier.apply(next, m);
    perft(gen, applier, next, depth - 1, c);
  }
}
TEST(Claims, FourPliesFromTheStartContainNoSpecialMoves) {
  RuleBook rules(Rules::Full);
  CheckDetector detector(rules.pieces());
  MoveApplier applier(rules);
  MoveGenerator gen(rules, detector, applier);
  Position start;
  ASSERT_TRUE(PositionParser(detector).parse(PositionParser::startRows(), chess::Color::White, start));
  const long expected[5] = {0, 20, 400, 8902, 197281};
  for (int depth = 1; depth <= 4; ++depth) {
    Count c;
    perft(gen, applier, start, depth, c);
    EXPECT_EQ(c.nodes, expected[depth]);
    EXPECT_EQ(c.castles + c.passant + c.promotions, 0);
  }
}
TEST(Claims, SavingOnlyTheRowsGivesTheRightBackAndLosesEnPassant) {
  auto g = chess::makeFullGameFrom({"....k..r", "........", "........", "........", "....p...", "........", "...P....", "K......."}, chess::Color::Black);
  g->move("e8", "e7"); g->move("a1", "b1"); g->move("e7", "e8"); g->move("d2", "d4");
  EXPECT_TRUE(canGo(*g, "e4", "d3"));
  EXPECT_FALSE(canGo(*g, "e8", "g8"));
  auto resumed = chess::makeFullGameFrom({"....k..r", "........", "........", "........", "...Pp...", "........", "........", ".K......"}, chess::Color::Black);
  EXPECT_FALSE(canGo(*resumed, "e4", "d3"));
  EXPECT_TRUE(canGo(*resumed, "e8", "g8"));
}`,
  "card-game": String.raw`
#include "bp_test.h"
#include "blackjack.h"
#include <random>
#include <type_traits>
using namespace cards;
static Deck deckOf(const std::vector<int>& ranks) {
  Deck d;
  for (const int r : ranks) d.push_back(Card{r, Suit::Clubs});
  return d;
}
static int totalOf(const Game& g, const std::string& who) { int t = -1; g.total(who, t); return t; }
TEST(Claims, TwoAcesAndAnEight) {
  auto g = makeBlackjack({"ann"}, deckOf({1, 10, 1, 7, 8, 13, 2}));
  g->deal();
  EXPECT_EQ(totalOf(*g, "ann"), 12);
  g->hit("ann");
  EXPECT_EQ(totalOf(*g, "ann"), 20);
  g->hit("ann");
  EXPECT_EQ(totalOf(*g, "ann"), 20);
  EXPECT_EQ(g->current(), "ann");
}
TEST(Claims, AnEmptyDeckKeepsTheTurnAndStopsTheDealerAtFive) {
  auto g = makeBlackjack({"ann"}, deckOf({10, 2, 2, 3}));
  g->deal();
  EXPECT_TRUE(g->hit("ann") == Status::DeckEmpty);
  EXPECT_EQ(g->current(), "ann");
  EXPECT_TRUE(g->stand("ann") == Status::Ok);
  EXPECT_EQ(g->dealerTotal(), 5);
  Result r = Result::Lose;
  g->result("ann", r);
  EXPECT_TRUE(r == Result::Win);
}
TEST(Claims, ANaturalAndAPlainWinLookTheSame) {
  auto g = makeBlackjack({"ann", "bob"}, deckOf({1, 10, 10, 13, 9, 7}));
  g->deal();
  g->stand("bob");
  Result a = Result::Lose, b = Result::Lose;
  g->result("ann", a);
  g->result("bob", b);
  EXPECT_TRUE(a == Result::Win && b == Result::Win);
  EXPECT_EQ(totalOf(*g, "ann"), 21);
}
TEST(Claims, BothDealerCardsAreVisibleDuringTheTurns) {
  auto g = makeBlackjack({"ann"}, deckOf({10, 10, 5, 6}));
  g->deal();
  EXPECT_TRUE(g->phase() == Phase::PlayerTurns);
  EXPECT_EQ(g->dealerHand().size(), 2u);
  EXPECT_EQ(g->dealerTotal(), 16);
}
// Can a hook (a const member function) of a game reach the table? The non-const one can, the const one cannot.
struct Probe : Blackjack {
  using Blackjack::Blackjack;
  template <class T> static auto reaches(T* g, int) -> decltype(g->table(), std::true_type{});
  template <class T> static std::false_type reaches(T*, long);
  static constexpr bool fromConst = decltype(reaches(static_cast<const Probe*>(nullptr), 0))::value;
  static constexpr bool fromMutable = decltype(reaches(static_cast<Probe*>(nullptr), 0))::value;
};
TEST(Claims, AConstHookCannotReachTheTable) {
  const bool fromConst = Probe::fromConst, fromMutable = Probe::fromMutable;
  EXPECT_FALSE(fromConst);
  EXPECT_TRUE(fromMutable);
}
TEST(Claims, TheFactoryRefusesAShortDeckButTheClassDoesNot) {
  EXPECT_TRUE(makeBlackjack({"ann"}, deckOf({2, 3, 4})) == nullptr);
  EXPECT_TRUE(makeShowdown({"ann"}, deckOf({2, 3, 4, 5, 6})) == nullptr);
  Blackjack direct({"ann"}, deckOf({2, 3, 4}), HouseRules{});
  EXPECT_TRUE(direct.phase() == Phase::Waiting);  // built without a word; deal() would read past the deck
}
TEST(Claims, ABustLosesEvenWhenTheDealerBusts) {
  auto g = makeBlackjack({"ann", "bob"}, deckOf({10, 10, 10, 6, 9, 6, 10, 10}));
  g->deal();
  g->hit("ann");
  g->stand("bob");
  Result a = Result::Win, b = Result::Lose;
  g->result("ann", a);
  g->result("bob", b);
  EXPECT_EQ(totalOf(*g, "ann"), 26);
  EXPECT_EQ(g->dealerTotal(), 26);
  EXPECT_TRUE(a == Result::Lose && b == Result::Win);
}
static int bestTotal(const std::vector<Card>& hand) {  // tries every way to count every Ace
  int best = 0, lowest = 1000;
  for (int mask = 0; mask < (1 << hand.size()); ++mask) {
    int sum = 0;
    for (std::size_t i = 0; i < hand.size(); ++i) sum += hand[i].rank == 1 ? (mask >> i & 1 ? 11 : 1) : std::min(hand[i].rank, 10);
    lowest = std::min(lowest, sum);
    if (sum <= 21) best = std::max(best, sum);
  }
  return best ? best : lowest;
}
TEST(Claims, TotalsMatchABruteForceOverEveryAce) {
  std::mt19937 rng(3);
  for (int i = 0; i < 500; ++i) {
    std::vector<int> ranks;
    for (int k = 0; k < 20; ++k) ranks.push_back(rng() % 3 ? 1 + static_cast<int>(rng() % 13) : 1);
    auto g = makeBlackjack({"ann"}, deckOf(ranks));
    g->deal();
    while (g->current() == "ann") {
      std::vector<Card> h;
      g->hand("ann", h);
      EXPECT_EQ(totalOf(*g, "ann"), bestTotal(h));
      rng() % 4 ? g->hit("ann") : g->stand("ann");
    }
    std::vector<Card> h;
    g->hand("ann", h);
    EXPECT_EQ(totalOf(*g, "ann"), bestTotal(h));
    EXPECT_EQ(g->dealerTotal(), bestTotal(g->dealerHand()));
  }
}
TEST(Claims, TheSoftSeventeenRuleTurnsAWinIntoALoss) {
  for (const bool soft : {false, true}) {
    HouseRules rules;
    rules.dealerHitsSoft17 = soft;
    auto g = makeBlackjackWith({"ann"}, deckOf({10, 1, 8, 6, 4}), rules);
    g->deal();
    g->stand("ann");
    Result r = Result::Push;
    g->result("ann", r);
    EXPECT_EQ(g->dealerTotal(), soft ? 21 : 17);
    EXPECT_TRUE(r == (soft ? Result::Lose : Result::Win));
  }
}`,
  scoreboard: String.raw`
#include "bp_test.h"
#include "api_storm2.h"
#include <functional>
#include <random>
#include <sstream>
#include <vector>
using namespace cricket;
struct Screen : ScoreListener {
  std::vector<Event> seen;
  std::function<void(const Event&)> then;
  void onEvent(const Event& e) override { seen.push_back(e); if (then) then(e); }
};
template <class M> static void fill(M& m, int perTeam) {
  for (int t = 0; t < 2; ++t) for (int i = 0; i < perTeam; ++i) m.addPlayer(t, std::string(t ? "b" : "a") + std::to_string(i));
}
static std::unique_ptr<Match> match(int overs, int perTeam = 4) {
  auto m = makeMatch(overs);
  fill(*m, perTeam);
  m->start();
  return m;
}
TEST(Claims, ASingleOffTheLastBallKeepsTheStrike) {
  auto m = match(2);
  for (int i = 0; i < 5; ++i) m->bowl({});
  EXPECT_EQ(m->striker(), "a0");
  m->bowl({1, Extra::None, false});
  EXPECT_EQ(m->striker(), "a0");
  auto dot = match(2);
  for (int i = 0; i < 6; ++i) dot->bowl({});
  EXPECT_EQ(dot->striker(), "a1");
}
TEST(Claims, ALateScreenHearsOnlyTheNextBallButGetsTheFullScore) {
  auto m = match(5);
  for (int i = 0; i < 4; ++i) m->bowl({4, Extra::None, false});
  auto late = std::make_shared<Screen>();
  m->subscribe(late);
  EXPECT_EQ(late->seen.size(), 0u);
  m->bowl({1, Extra::None, false});
  ASSERT_EQ(late->seen.size(), 1u);
  EXPECT_EQ(late->seen[0].runs, 17);
  EXPECT_EQ(late->seen[0].balls, 5);
  EXPECT_EQ(m->batter("a0").runs, 17);
}
TEST(Claims, AFiftyCanBeJumpedOver) {
  auto m = match(5);
  auto s = std::make_shared<Screen>();
  for (int i = 0; i < 2; ++i) m->bowl({6, Extra::None, false});
  m->bowl({1, Extra::None, false});  // a1 on strike, 1 run from a0 and 12 before
  m->bowl({1, Extra::None, false});  // a0 back
  m->bowl({6, Extra::None, false});
  m->bowl({6, Extra::None, false});  // over: a1 on strike, a0 has 25
  m->bowl({1, Extra::None, false});
  m->bowl({6, Extra::None, false});
  m->bowl({6, Extra::None, false});
  m->bowl({6, Extra::None, false});  // a0 has 43
  m->bowl({4, Extra::None, false});  // 47
  m->subscribe(s);
  EXPECT_EQ(m->batter("a0").runs, 47);
  m->bowl({4, Extra::None, false});
  EXPECT_EQ(m->batter("a0").runs, 51);
  EXPECT_EQ(s->seen[0].batter, "a0");
  EXPECT_EQ(s->seen[0].runs, 53);  // the team's runs, not the batter's
}
TEST(Claims, BowlingFromInsideAListenerTurnsTheOrderRound) {
  auto m = match(2);
  auto first = std::make_shared<Screen>();
  auto second = std::make_shared<Screen>();
  Match* raw = m.get();
  first->then = [raw](const Event& e) { if (e.balls == 1) raw->bowl({}); };
  m->subscribe(first);
  m->subscribe(second);
  m->bowl({});
  ASSERT_EQ(second->seen.size(), 2u);
  EXPECT_EQ(second->seen[0].balls, 2);
  EXPECT_EQ(second->seen[1].balls, 1);
}
TEST(Claims, AScreenUnsubscribedDuringABallStillHearsAllOfIt) {
  auto m = match(2);
  auto first = std::make_shared<Screen>();
  auto second = std::make_shared<Screen>();
  Match* raw = m.get();
  m->subscribe(first);
  m->subscribe(second);
  first->then = [&](const Event&) { raw->unsubscribe(second); };
  m->bowl({0, Extra::None, true});
  EXPECT_EQ(second->seen.size(), 2u);
  m->bowl({});
  EXPECT_EQ(second->seen.size(), 2u);
  // A screen that is destroyed in the middle is skipped at once.
  auto n = match(2);
  auto killer = std::make_shared<Screen>();
  auto victim = std::make_shared<Screen>();
  int heard = 0;
  victim->then = [&](const Event&) { ++heard; };
  n->subscribe(killer);
  n->subscribe(victim);
  killer->then = [&](const Event&) { victim.reset(); };
  n->bowl({0, Extra::None, true});
  EXPECT_EQ(heard, 0);
}
static std::string show(const CorrectableMatch& m) {
  std::ostringstream o;
  for (int i = 0; i < 2; ++i) { const Score s = m.score(i); o << s.runs << ' ' << s.wickets << ' ' << s.balls << ' ' << s.extras << '|'; }
  for (const char* t : {"a", "b"}) for (int i = 0; i < 4; ++i) {
    const std::string n = t + std::to_string(i);
    const BatterCard b = m.batter(n);
    const BowlerCard w = m.bowler(n);
    o << b.runs << ' ' << b.balls << ' ' << b.out << ' ' << w.balls << ' ' << w.runs << ' ' << w.wickets << ' ' << w.maidens << '|';
  }
  o << m.striker() << ' ' << m.nonStriker() << ' ' << static_cast<int>(m.result().outcome) << ' ' << m.result().margin;
  return o.str();
}
static void chooseAny(CorrectableMatch& m) {
  for (const char* t : {"a", "b"}) for (int i = 0; i < 4; ++i) if (m.setBowler(t + std::to_string(i)) == Status::Ok) return;
}
TEST(Claims, UndoWalksBackThroughEveryRecordedReadout) {
  std::mt19937 rng(9);
  int finished = 0;
  for (int round = 0; round < 60; ++round) {
    auto m = makeCorrectableMatch(2);
    fill(*m, 4);
    m->start();
    std::vector<std::string> before;
    for (int i = 0; i < 40 && m->result().outcome == Outcome::InProgress; ++i) {
      const std::string shown = show(*m);
      const Ball ball = rng() % 6 == 0 ? Ball{0, Extra::None, true} : Ball{static_cast<int>(1 + rng() % 6), static_cast<Extra>(rng() % 5), false};
      if (m->bowl(ball) == Status::NoBowler) {
        chooseAny(*m);
        if (m->bowl(ball) != Status::Ok) break;
      }
      before.push_back(shown);
    }
    if (m->result().outcome != Outcome::InProgress) ++finished;
    while (!before.empty()) {
      ASSERT_TRUE(m->undoLastBall() == Status::Ok);
      EXPECT_EQ(show(*m), before.back());
      before.pop_back();
    }
    EXPECT_TRUE(m->undoLastBall() == Status::NothingToUndo);
  }
  EXPECT_GT(finished, 20);
}
TEST(Claims, AFinishedMatchCanBeReopened) {
  auto m = makeCorrectableMatch(1);
  fill(*m, 2);
  m->start();
  auto tv = std::make_shared<Screen>();
  m->setBowler("b0");
  m->bowl({1, Extra::None, false});
  m->bowl({0, Extra::None, true});
  m->setBowler("a0");
  m->subscribe(tv);
  m->bowl({0, Extra::None, true});
  EXPECT_TRUE(tv->seen.back().kind == EventKind::MatchEnd);
  EXPECT_TRUE(m->result().outcome == Outcome::FirstTeamWon);
  const auto heard = tv->seen.size();
  EXPECT_TRUE(m->undoLastBall() == Status::Ok);
  EXPECT_EQ(tv->seen.size(), heard + 1);
  EXPECT_TRUE(tv->seen.back().kind == EventKind::Undo);
  EXPECT_TRUE(m->result().outcome == Outcome::InProgress);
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
