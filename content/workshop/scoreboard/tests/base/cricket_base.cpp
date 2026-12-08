#include <memory>
#include <string>
#include <vector>

#include "api.h"
#include "bp_test.h"

namespace {
using cricket::Ball;
using cricket::Extra;
using cricket::Status;

#define IS(call, expected) EXPECT_TRUE((call) == Status::expected)

const Ball kDot{0, Extra::None, false};
const Ball kOut{0, Extra::None, true};
Ball runs(int n) { return Ball{n, Extra::None, false}; }
Ball extra(Extra kind, int n) { return Ball{n, kind, false}; }

// Writes every event it hears as "kind:innings:runs/wickets:balls:batter" into a shared log.
class Recorder : public cricket::ScoreListener {
 public:
  Recorder(std::string tag, std::shared_ptr<std::vector<std::string>> log) : tag_(std::move(tag)), log_(std::move(log)) {}
  void onEvent(const cricket::Event& e) override {
    static const char* kNames[] = {"Ball", "Wicket", "Over", "Innings", "Match", "Undo"};
    log_->push_back(tag_ + kNames[static_cast<int>(e.kind)] + ":" + std::to_string(e.innings) + ":" + std::to_string(e.runs) + "/" +
                    std::to_string(e.wickets) + ":" + std::to_string(e.balls) + (e.batter.empty() ? "" : ":" + e.batter));
  }

 private:
  std::string tag_;
  std::shared_ptr<std::vector<std::string>> log_;
};

std::string join(const std::vector<std::string>& xs) {
  std::string out;
  for (const auto& x : xs) out += (out.empty() ? "" : " ") + x;
  return out;
}

// Team 0 is a1..aN, team 1 is b1..bN, started.
std::unique_ptr<cricket::Match> started(int overs, int players) {
  auto m = cricket::makeMatch(overs);
  for (int i = 1; i <= players; ++i) {
    m->addPlayer(0, "a" + std::to_string(i));
    m->addPlayer(1, "b" + std::to_string(i));
  }
  m->start();
  return m;
}

std::string ends(const cricket::Match& m) { return m.striker() + "|" + m.nonStriker(); }
}  // namespace

TEST(Setup, PlayersAndStartCheckInTheDocumentedOrder) {
  EXPECT_TRUE(cricket::makeMatch(0) == nullptr);
  EXPECT_TRUE(cricket::makeMatch(51) == nullptr);
  EXPECT_TRUE(cricket::makeMatch(1) != nullptr);
  EXPECT_TRUE(cricket::makeMatch(50) != nullptr);
  auto m = cricket::makeMatch(2);
  IS(m->bowl(kDot), NotStarted);
  IS(m->addPlayer(2, "x"), InvalidInput);
  IS(m->addPlayer(-1, "x"), InvalidInput);
  IS(m->addPlayer(0, ""), InvalidInput);
  IS(m->addPlayer(0, std::string(33, 'x')), InvalidInput);
  IS(m->addPlayer(0, std::string(32, 'x')), Ok);
  IS(m->addPlayer(0, "ann"), Ok);
  IS(m->addPlayer(1, "ann"), DuplicatePlayer);
  IS(m->addPlayer(0, "ann"), DuplicatePlayer);
  IS(m->addPlayer(1, "ben"), Ok);
  IS(m->start(), InvalidInput);
  EXPECT_EQ(m->striker(), std::string());
  for (int i = 0; i < 10; ++i) IS(m->addPlayer(1, "b" + std::to_string(i)), Ok);
  IS(m->addPlayer(1, "b10"), TeamFull);
  IS(m->addPlayer(1, "ann"), DuplicatePlayer);  // a duplicate is reported before a full team
  IS(m->addPlayer(1, ""), InvalidInput);
  IS(m->start(), Ok);
  IS(m->start(), AlreadyStarted);
  IS(m->addPlayer(0, "late"), AlreadyStarted);
  EXPECT_EQ(m->striker(), std::string(32, 'x'));
  EXPECT_EQ(m->nonStriker(), std::string("ann"));
  EXPECT_EQ(m->result().outcome == cricket::Outcome::InProgress, true);
}

TEST(Balls, ImpossibleDeliveriesAreRefusedAndChangeNothing) {
  auto m = started(2, 3);
  IS(m->bowl(runs(-1)), InvalidInput);
  IS(m->bowl(runs(7)), InvalidInput);
  IS(m->bowl(extra(Extra::Bye, 0)), InvalidInput);
  IS(m->bowl(extra(Extra::LegBye, 0)), InvalidInput);
  IS(m->bowl(extra(Extra::Wide, 7)), InvalidInput);
  IS(m->bowl(Ball{1, Extra::None, true}), InvalidInput);
  IS(m->bowl(Ball{0, Extra::Wide, true}), InvalidInput);
  IS(m->bowl(Ball{0, Extra::NoBall, true}), InvalidInput);
  IS(m->bowl(Ball{1, Extra::Bye, true}), InvalidInput);
  const auto s = m->score(0);
  EXPECT_EQ(s.runs + s.wickets + s.balls + s.extras, 0);
  EXPECT_EQ(m->batter("a1").balls, 0);
  IS(m->bowl(extra(Extra::Bye, 6)), Ok);
  IS(m->bowl(extra(Extra::Wide, 6)), Ok);
  IS(m->bowl(runs(6)), Ok);
  EXPECT_EQ(m->score(0).runs, 19);
}

TEST(Scoring, RunsExtrasAndBallsFollowTheKindOfDelivery) {
  auto m = started(5, 3);
  IS(m->bowl(runs(4)), Ok);                  // a1 4 (1 ball)
  IS(m->bowl(extra(Extra::Wide, 0)), Ok);    // +1 extra, not legal, not faced
  IS(m->bowl(extra(Extra::Wide, 2)), Ok);    // +3 extras
  IS(m->bowl(extra(Extra::NoBall, 2)), Ok);  // +1 extra, a1 +2, faced, not legal
  IS(m->bowl(extra(Extra::Bye, 2)), Ok);     // +2 extras, legal, faced
  IS(m->bowl(extra(Extra::LegBye, 4)), Ok);  // +4 extras, legal, faced
  const auto s = m->score(0);
  EXPECT_EQ(s.runs, 4 + 1 + 3 + 3 + 2 + 4);
  EXPECT_EQ(s.extras, 1 + 3 + 1 + 2 + 4);
  EXPECT_EQ(s.balls, 3);
  EXPECT_EQ(s.wickets, 0);
  EXPECT_EQ(m->batter("a1").runs, 6);
  EXPECT_EQ(m->batter("a1").balls, 4);
  EXPECT_EQ(m->batter("a2").balls, 0);
  EXPECT_EQ(m->batter("a2").out, false);
  EXPECT_EQ(m->batter("a3").balls + m->batter("nobody").runs, 0);
  EXPECT_EQ(m->score(1).runs + m->score(2).runs + m->score(-1).runs, 0);
}

TEST(Strike, OddRunsCrossAndThePenaltyRunIsNotRun) {
  auto m = started(5, 3);
  EXPECT_EQ(ends(*m), std::string("a1|a2"));
  IS(m->bowl(runs(1)), Ok);
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  IS(m->bowl(extra(Extra::Wide, 0)), Ok);
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  IS(m->bowl(extra(Extra::NoBall, 0)), Ok);
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  IS(m->bowl(extra(Extra::Wide, 1)), Ok);
  EXPECT_EQ(ends(*m), std::string("a1|a2"));
  IS(m->bowl(extra(Extra::LegBye, 3)), Ok);
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  IS(m->bowl(runs(4)), Ok);
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  IS(m->bowl(runs(5)), Ok);
  EXPECT_EQ(ends(*m), std::string("a1|a2"));
  EXPECT_EQ(m->batter("a2").runs, 9);
  EXPECT_EQ(m->batter("a2").balls, 3);  // the no-ball, the four and the five; never the wides
  EXPECT_EQ(m->batter("a1").balls, 2);
}

TEST(Strike, TheOverIsBowledFromTheOtherEnd) {
  auto m = started(5, 3);
  for (int i = 0; i < 5; ++i) IS(m->bowl(kDot), Ok);
  IS(m->bowl(extra(Extra::Wide, 0)), Ok);
  EXPECT_EQ(ends(*m), std::string("a1|a2"));
  IS(m->bowl(kDot), Ok);  // the 6th legal ball: ends change
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  for (int i = 0; i < 5; ++i) IS(m->bowl(kDot), Ok);
  IS(m->bowl(runs(1)), Ok);  // a single off the last ball keeps the striker on strike for the next over
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  EXPECT_EQ(m->score(0).balls, 12);
}

TEST(Strike, TheNewBatterComesInAtTheEndOfTheBatterWhoIsOut) {
  auto m = started(5, 4);
  IS(m->bowl(runs(1)), Ok);
  IS(m->bowl(kOut), Ok);  // a2 out on strike: a3 in at a2's end, on strike
  EXPECT_EQ(ends(*m), std::string("a3|a1"));
  EXPECT_EQ(m->batter("a2").out, true);
  EXPECT_EQ(m->batter("a2").balls, 1);
  for (int i = 0; i < 3; ++i) IS(m->bowl(kDot), Ok);
  IS(m->bowl(kOut), Ok);  // the 6th ball: a3 out, a4 in at that end, then the ends change
  EXPECT_EQ(ends(*m), std::string("a1|a4"));
  EXPECT_EQ(m->score(0).wickets, 2);
  EXPECT_EQ(m->batter("a4").out, false);
}

TEST(Innings, EndsAllOutWithOneBatterLeftAndTheOtherTeamBats) {
  auto m = started(5, 3);
  IS(m->bowl(runs(2)), Ok);
  IS(m->bowl(kOut), Ok);
  EXPECT_EQ(ends(*m), std::string("a3|a2"));
  IS(m->bowl(runs(3)), Ok);
  IS(m->bowl(kOut), Ok);  // a2 out: two of three are out, so the innings ends
  EXPECT_EQ(m->score(0).wickets, 2);
  EXPECT_EQ(m->score(0).runs, 5);
  EXPECT_EQ(m->score(0).balls, 4);
  EXPECT_EQ(ends(*m), std::string("b1|b2"));
  IS(m->bowl(runs(1)), Ok);
  EXPECT_EQ(m->score(1).runs, 1);
  EXPECT_EQ(m->score(0).runs, 5);
  EXPECT_EQ(m->batter("a3").out, false);
  EXPECT_EQ(m->batter("a3").runs, 3);
}

TEST(Innings, EndsWhenItsLegalBallsAreUsed) {
  auto m = started(1, 3);
  for (int i = 0; i < 5; ++i) IS(m->bowl(runs(2)), Ok);
  IS(m->bowl(extra(Extra::Wide, 0)), Ok);
  IS(m->bowl(extra(Extra::NoBall, 0)), Ok);
  EXPECT_EQ(m->score(0).balls, 5);
  EXPECT_EQ(ends(*m), std::string("a1|a2"));
  IS(m->bowl(runs(2)), Ok);
  EXPECT_EQ(m->score(0).runs, 14);
  EXPECT_EQ(ends(*m), std::string("b1|b2"));
  EXPECT_EQ(m->score(1).balls, 0);
}

TEST(Result, TheChaseEndsAsSoonAsTheTargetIsPassed) {
  auto m = started(2, 4);
  for (int i = 0; i < 12; ++i) IS(m->bowl(runs(1)), Ok);  // 12 off 2 overs
  IS(m->bowl(kOut), Ok);
  IS(m->bowl(runs(6)), Ok);
  IS(m->bowl(runs(6)), Ok);  // 12: level, not yet past
  EXPECT_EQ(m->result().outcome == cricket::Outcome::InProgress, true);
  IS(m->bowl(extra(Extra::Wide, 0)), Ok);  // 13: won, mid-over, by a wide
  EXPECT_EQ(m->result().outcome == cricket::Outcome::SecondTeamWon, true);
  EXPECT_EQ(m->result().margin, 2);  // 4 players: 3 wickets to lose, 1 lost
  IS(m->bowl(kDot), MatchOver);
  EXPECT_EQ(m->striker(), std::string());
  EXPECT_EQ(m->nonStriker(), std::string());
  EXPECT_EQ(m->score(1).runs, 13);
  EXPECT_EQ(m->score(1).balls, 3);
}

TEST(Result, FirstTeamWinsByRunsAndEqualScoresAreATie) {
  auto m = started(1, 2);
  for (int i = 0; i < 6; ++i) IS(m->bowl(runs(2)), Ok);  // 12
  IS(m->bowl(runs(4)), Ok);
  IS(m->bowl(kOut), Ok);  // all out for 4 with 2 players
  EXPECT_EQ(m->result().outcome == cricket::Outcome::FirstTeamWon, true);
  EXPECT_EQ(m->result().margin, 8);

  auto t = started(1, 3);
  for (int i = 0; i < 6; ++i) IS(t->bowl(runs(1)), Ok);  // 6
  for (int i = 0; i < 5; ++i) IS(t->bowl(runs(1)), Ok);
  IS(t->bowl(kDot), Ok);  // 5 off the over
  EXPECT_EQ(t->result().outcome == cricket::Outcome::FirstTeamWon, true);
  EXPECT_EQ(t->result().margin, 1);

  auto u = started(1, 3);
  for (int i = 0; i < 6; ++i) IS(u->bowl(runs(1)), Ok);
  for (int i = 0; i < 6; ++i) IS(u->bowl(runs(1)), Ok);
  EXPECT_EQ(u->result().outcome == cricket::Outcome::Tie, true);
  EXPECT_EQ(u->result().margin, 0);
}

TEST(Events, ArriveInTheDocumentedOrderWithTheScoreAfterTheDelivery) {
  auto m = started(1, 2);
  auto log = std::make_shared<std::vector<std::string>>();
  auto rec = std::make_shared<Recorder>("", log);
  IS(m->subscribe(rec), Ok);
  for (int i = 0; i < 5; ++i) m->bowl(kDot);
  log->clear();
  IS(m->bowl(kOut), Ok);  // the last ball of the only over takes the last wicket: every event at once
  EXPECT_EQ(join(*log), std::string("Ball:0:0/1:6:a1 Wicket:0:0/1:6:a1 Over:0:0/1:6 Innings:0:0/1:6"));
  log->clear();
  IS(m->bowl(extra(Extra::NoBall, 1)), Ok);
  EXPECT_EQ(join(*log), std::string("Ball:1:2/0:0:b1 Innings:1:2/0:0 Match:1:2/0:0"));
  EXPECT_EQ(m->result().margin, 1);
}

TEST(Events, ListenersAreHeldWeaklyAndToldEventByEventInSubscriptionOrder) {
  auto m = started(5, 3);
  auto log = std::make_shared<std::vector<std::string>>();
  auto first = std::make_shared<Recorder>("1", log);
  auto second = std::make_shared<Recorder>("2", log);
  std::shared_ptr<cricket::ScoreListener> none;
  IS(m->subscribe(none), InvalidInput);
  IS(m->subscribe(first), Ok);
  IS(m->subscribe(second), Ok);
  IS(m->subscribe(first), AlreadySubscribed);
  IS(m->bowl(kOut), Ok);
  EXPECT_EQ(join(*log), std::string("1Ball:0:0/1:1:a1 2Ball:0:0/1:1:a1 1Wicket:0:0/1:1:a1 2Wicket:0:0/1:1:a1"));
  log->clear();
  IS(m->unsubscribe(first), Ok);
  IS(m->unsubscribe(first), NotSubscribed);
  IS(m->bowl(runs(2)), Ok);
  EXPECT_EQ(join(*log), std::string("2Ball:0:2/1:2:a3"));
  log->clear();
  std::weak_ptr<Recorder> watch = second;
  second.reset();
  EXPECT_EQ(watch.expired(), true);  // the match did not keep it alive
  IS(m->bowl(runs(1)), Ok);
  EXPECT_EQ(log->size(), 0u);
  IS(m->subscribe(first), Ok);
  IS(m->bowl(kDot), Ok);
  EXPECT_EQ(join(*log), std::string("1Ball:0:3/1:4:a2"));
}
