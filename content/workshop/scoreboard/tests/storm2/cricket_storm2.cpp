#include <memory>
#include <string>
#include <vector>

#include "api_storm2.h"
#include "bp_test.h"

namespace {
using cricket::Ball;
using cricket::Extra;
using cricket::Status;

#define IS(call, expected) EXPECT_TRUE((call) == Status::expected)

const Ball kDot{0, Extra::None, false};
const Ball kOut{0, Extra::None, true};
Ball runs(int n) { return Ball{n, Extra::None, false}; }

class Recorder : public cricket::ScoreListener {
 public:
  void onEvent(const cricket::Event& e) override {
    static const char* kNames[] = {"Ball", "Wicket", "Over", "Innings", "Match", "Undo"};
    log += (log.empty() ? "" : " ") + std::string(kNames[static_cast<int>(e.kind)]) + ":" + std::to_string(e.innings) + ":" +
           std::to_string(e.runs) + "/" + std::to_string(e.wickets) + ":" + std::to_string(e.balls);
  }
  std::string log;
};

std::unique_ptr<cricket::CorrectableMatch> startedCorrectable(int overs, int players) {
  auto m = cricket::makeCorrectableMatch(overs);
  for (int i = 1; i <= players; ++i) {
    m->addPlayer(0, "a" + std::to_string(i));
    m->addPlayer(1, "b" + std::to_string(i));
  }
  m->start();
  return m;
}

std::string ends(const cricket::Match& m) { return m.striker() + "|" + m.nonStriker(); }
}  // namespace

TEST(Undo, TakesBackTheBallButNotTheBowlerChosenBeforeIt) {
  EXPECT_TRUE(cricket::makeCorrectableMatch(51) == nullptr);
  auto fresh = cricket::makeCorrectableMatch(5);
  IS(fresh->undoLastBall(), NotStarted);
  auto m = startedCorrectable(5, 3);
  IS(m->undoLastBall(), NothingToUndo);
  IS(m->setBowler("b1"), Ok);
  IS(m->undoLastBall(), NothingToUndo);
  IS(m->bowl(runs(1)), Ok);
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  IS(m->undoLastBall(), Ok);
  EXPECT_EQ(ends(*m), std::string("a1|a2"));
  EXPECT_EQ(m->score(0).runs + m->score(0).balls, 0);
  EXPECT_EQ(m->batter("a1").runs + m->batter("a1").balls, 0);
  EXPECT_EQ(m->bowler("b1").balls + m->bowler("b1").runs, 0);
  IS(m->undoLastBall(), NothingToUndo);
  IS(m->setBowler("b2"), Ok);  // the over has no delivery again, so the choice may change
  IS(m->setBowler("b1"), Ok);
  IS(m->bowl(runs(2)), Ok);    // b1 is still chosen: no NoBowler
  EXPECT_EQ(m->bowler("b1").runs, 2);
}

TEST(Undo, TakesBackAWicketAndTheBatterWhoCameIn) {
  auto m = startedCorrectable(5, 4);
  IS(m->setBowler("b1"), Ok);
  IS(m->bowl(runs(3)), Ok);
  IS(m->bowl(kOut), Ok);
  EXPECT_EQ(ends(*m), std::string("a3|a1"));
  IS(m->undoLastBall(), Ok);
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  EXPECT_EQ(m->batter("a2").out, false);
  EXPECT_EQ(m->score(0).wickets, 0);
  EXPECT_EQ(m->bowler("b1").wickets, 0);
  IS(m->bowl(runs(1)), Ok);
  EXPECT_EQ(m->batter("a2").runs, 1);
  EXPECT_EQ(m->batter("a2").balls, 1);
  EXPECT_EQ(m->score(0).runs, 4);
}

TEST(Undo, ReopensTheOverAndForgetsTheNextOversBowler) {
  auto m = startedCorrectable(5, 3);
  IS(m->setBowler("b1"), Ok);
  for (int i = 0; i < 6; ++i) IS(m->bowl(kDot), Ok);
  EXPECT_EQ(m->bowler("b1").maidens, 1);
  EXPECT_EQ(ends(*m), std::string("a2|a1"));
  IS(m->setBowler("b2"), Ok);
  IS(m->undoLastBall(), Ok);
  EXPECT_EQ(ends(*m), std::string("a1|a2"));
  EXPECT_EQ(m->bowler("b1").maidens, 0);
  EXPECT_EQ(m->bowler("b1").balls, 5);
  IS(m->setBowler("b2"), OverInProgress);  // b1's over is open again
  IS(m->bowl(runs(4)), Ok);
  EXPECT_EQ(m->bowler("b1").runs, 4);
  EXPECT_EQ(m->bowler("b2").balls, 0);
  IS(m->bowl(kDot), NoBowler);  // the choice of b2 was made after the undone ball, so it is gone
}

TEST(Undo, ReopensAFinishedMatchAndWalksBackAcrossInnings) {
  auto m = startedCorrectable(1, 2);
  IS(m->setBowler("b1"), Ok);
  IS(m->bowl(runs(2)), Ok);
  IS(m->bowl(kOut), Ok);  // all out for 2
  IS(m->setBowler("a1"), Ok);
  IS(m->bowl(runs(4)), Ok);  // won
  EXPECT_EQ(m->result().outcome == cricket::Outcome::SecondTeamWon, true);
  IS(m->undoLastBall(), Ok);
  EXPECT_EQ(m->result().outcome == cricket::Outcome::InProgress, true);
  EXPECT_EQ(ends(*m), std::string("b1|b2"));
  IS(m->bowl(kOut), Ok);  // a1 is still bowling; now the second innings is all out
  EXPECT_EQ(m->result().outcome == cricket::Outcome::FirstTeamWon, true);
  EXPECT_EQ(m->result().margin, 2);
  IS(m->undoLastBall(), Ok);
  IS(m->undoLastBall(), Ok);  // the ball that ended the first innings
  EXPECT_EQ(ends(*m), std::string("a1|a2"));
  EXPECT_EQ(m->score(0).wickets, 0);
  EXPECT_EQ(m->score(0).runs, 2);
  EXPECT_EQ(m->score(1).runs + m->score(1).balls, 0);
  EXPECT_EQ(m->bowler("a1").balls, 0);
  IS(m->bowl(runs(6)), Ok);
  EXPECT_EQ(m->score(0).runs, 8);
  EXPECT_EQ(m->bowler("b1").runs, 8);
}

TEST(Undo, ListenersHearOnlyTheUndoWithTheScoreAfterIt) {
  auto m = startedCorrectable(1, 2);
  auto rec = std::make_shared<Recorder>();
  IS(m->subscribe(rec), Ok);
  IS(m->setBowler("b1"), Ok);
  IS(m->bowl(runs(2)), Ok);
  IS(m->bowl(kOut), Ok);
  rec->log.clear();
  IS(m->undoLastBall(), Ok);
  EXPECT_EQ(rec->log, std::string("Undo:0:2/0:1"));
  rec->log.clear();
  IS(m->undoLastBall(), Ok);
  EXPECT_EQ(rec->log, std::string("Undo:0:0/0:0"));
  rec->log.clear();
  IS(m->bowl(runs(1)), Ok);
  EXPECT_EQ(rec->log, std::string("Ball:0:1/0:1"));
}
