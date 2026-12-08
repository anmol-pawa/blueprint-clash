#include <memory>
#include <string>

#include "api_storm1.h"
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

std::unique_ptr<cricket::BowlingMatch> startedBowling(int overs, int players) {
  auto m = cricket::makeBowlingMatch(overs);
  for (int i = 1; i <= players; ++i) {
    m->addPlayer(0, "a" + std::to_string(i));
    m->addPlayer(1, "b" + std::to_string(i));
  }
  m->start();
  return m;
}

void dots(cricket::BowlingMatch& m, int n) {
  for (int i = 0; i < n; ++i) m.bowl(kDot);
}
}  // namespace

TEST(Bowlers, SetBowlerChecksInTheDocumentedOrder) {
  EXPECT_TRUE(cricket::makeBowlingMatch(0) == nullptr);
  auto fresh = cricket::makeBowlingMatch(5);
  IS(fresh->setBowler("b1"), NotStarted);
  auto m = startedBowling(5, 3);
  IS(m->bowl(runs(7)), InvalidInput);
  IS(m->bowl(kDot), NoBowler);
  IS(m->setBowler("ghost"), UnknownPlayer);
  IS(m->setBowler("a1"), WrongTeam);
  IS(m->setBowler("b1"), Ok);
  IS(m->setBowler("b2"), Ok);  // changed before the over's first delivery
  IS(m->bowl(extra(Extra::Wide, 0)), Ok);
  IS(m->setBowler("b1"), OverInProgress);
  IS(m->setBowler("b2"), OverInProgress);
  IS(m->setBowler("a2"), WrongTeam);
  IS(m->setBowler("nobody"), UnknownPlayer);
  dots(*m, 6);
  EXPECT_EQ(m->bowler("b2").balls, 6);
  EXPECT_EQ(m->bowler("b1").balls, 0);
  IS(m->bowl(kDot), NoBowler);  // a new over has no bowler
  IS(m->setBowler("b2"), ConsecutiveOvers);
  IS(m->setBowler("b1"), Ok);
  IS(m->bowl(kDot), Ok);
}

TEST(Bowlers, NoBowlerBowlsMoreThanAFifthOfTheOversRoundedUp) {
  auto m = startedBowling(6, 4);  // limit 2
  for (const char* who : {"b1", "b2", "b1", "b2"}) {
    IS(m->setBowler(who), Ok);
    dots(*m, 6);
  }
  IS(m->setBowler("b2"), ConsecutiveOvers);
  IS(m->setBowler("b1"), OverLimit);
  IS(m->setBowler("b3"), Ok);
  dots(*m, 6);
  IS(m->setBowler("b3"), ConsecutiveOvers);
  IS(m->setBowler("b2"), OverLimit);
  IS(m->setBowler("b4"), Ok);
  dots(*m, 6);
  EXPECT_EQ(m->score(0).balls, 36);
  EXPECT_EQ(m->bowler("b1").maidens, 2);

  auto one = startedBowling(1, 3);  // limit 1, and a 1-over innings ends after one over
  IS(one->setBowler("b1"), Ok);
  dots(*one, 6);
  IS(one->setBowler("a1"), Ok);  // the second innings: team 0 bowls
}

TEST(Figures, ByesAreNotTheBowlersAndAMaidenIsAWholeOverWithoutRuns) {
  auto m = startedBowling(10, 4);  // limit 2
  IS(m->setBowler("b1"), Ok);
  IS(m->bowl(kDot), Ok);
  IS(m->bowl(extra(Extra::Bye, 4)), Ok);
  IS(m->bowl(extra(Extra::LegBye, 1)), Ok);
  IS(m->bowl(kOut), Ok);
  dots(*m, 2);
  const auto b1 = m->bowler("b1");
  EXPECT_EQ(b1.balls, 6);
  EXPECT_EQ(b1.runs, 0);
  EXPECT_EQ(b1.wickets, 1);
  EXPECT_EQ(b1.maidens, 1);  // byes and leg byes do not spoil a maiden
  EXPECT_EQ(m->score(0).runs, 5);
  IS(m->setBowler("b2"), Ok);
  IS(m->bowl(extra(Extra::Wide, 0)), Ok);
  IS(m->bowl(extra(Extra::NoBall, 2)), Ok);
  IS(m->bowl(runs(4)), Ok);
  dots(*m, 5);
  const auto b2 = m->bowler("b2");
  EXPECT_EQ(b2.balls, 6);
  EXPECT_EQ(b2.runs, 1 + 3 + 4);
  EXPECT_EQ(b2.maidens, 0);
  IS(m->setBowler("b1"), Ok);
  IS(m->bowl(extra(Extra::Wide, 0)), Ok);  // a wide alone spoils a maiden
  dots(*m, 6);
  EXPECT_EQ(m->bowler("b1").maidens, 1);
  EXPECT_EQ(m->bowler("b1").runs, 1);
  EXPECT_EQ(m->bowler("a1").balls + m->bowler("ghost").balls, 0);
}

TEST(Figures, AnUnfinishedOverIsNoMaidenAndTheNextInningsStartsWithoutABowler) {
  auto m = startedBowling(5, 3);
  IS(m->setBowler("b1"), Ok);
  IS(m->bowl(kOut), Ok);
  IS(m->bowl(kDot), Ok);
  IS(m->bowl(kOut), Ok);  // all out after 3 balls, nothing conceded
  const auto b1 = m->bowler("b1");
  EXPECT_EQ(b1.balls, 3);
  EXPECT_EQ(b1.wickets, 2);
  EXPECT_EQ(b1.maidens, 0);
  IS(m->bowl(kDot), NoBowler);
  IS(m->setBowler("b2"), WrongTeam);
  IS(m->setBowler("a1"), Ok);
  IS(m->bowl(runs(1)), Ok);
  EXPECT_EQ(m->bowler("a1").runs, 1);
  EXPECT_EQ(m->result().outcome == cricket::Outcome::SecondTeamWon, true);
  IS(m->setBowler("a2"), MatchOver);
}
