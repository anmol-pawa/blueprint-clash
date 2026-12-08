#pragma once
// Public API for the Cricket scoreboard problem. The hidden tests only use what is declared here.
// You implement cricket::makeMatch() (in any of your .cpp files); everything behind it is your design.
#include <memory>
#include <string>

namespace cricket {

enum class Status {
  Ok,
  InvalidInput,       // a bad name, team number or ball (see Ball)
  DuplicatePlayer,    // a player with this name is already in either team
  TeamFull,           // the team already has kMaxPlayers players
  AlreadyStarted,     // addPlayer() or start() after start()
  NotStarted,         // the match has not started
  MatchOver,          // the match has finished
  AlreadySubscribed,  // this listener is already subscribed
  NotSubscribed,      // unsubscribe() of a listener that is not subscribed
  // (storm 1)
  UnknownPlayer,      // no player with this name
  WrongTeam,          // the bowler belongs to the batting team
  OverInProgress,     // a bowler cannot be changed once the over has had a delivery
  ConsecutiveOvers,   // the bowler bowled the previous over of this innings
  OverLimit,          // the bowler has bowled their maximum number of overs
  NoBowler,           // bowl() before a bowler was chosen for the over
  // (storm 2)
  NothingToUndo,      // undoLastBall() with no ball bowled in the match
};

constexpr int kMinPlayers = 2;
constexpr int kMaxPlayers = 11;
constexpr int kBallsPerOver = 6;

enum class Extra { None, Wide, NoBall, Bye, LegBye };

// One delivery as the scorer records it.
//   runs: what the batters ran or the boundary they hit, 0 to 6.
//   extra None:   runs go to the striker and the team; a legal ball, faced by the striker.
//   extra Wide:   the team gets 1 + runs, the striker gets nothing; NOT a legal ball and NOT faced.
//   extra NoBall: the team gets 1 + runs and the striker gets the runs; NOT a legal ball, but faced by the striker.
//   extra Bye or LegBye: runs (1 to 6, never 0) go to the team only; a legal ball, faced by the striker.
//   wicket: the striker is out. Only on a ball with extra None and 0 runs.
// Anything else is InvalidInput. The batters swap ends when `runs` is odd (the 1-run penalty of a wide or no-ball is
// not run). After the 6th legal ball of an over they swap ends again: the over is bowled from the other end.
struct Ball {
  int runs = 0;
  Extra extra = Extra::None;
  bool wicket = false;
};

struct Score {
  int runs = 0;
  int wickets = 0;
  int balls = 0;   // legal balls
  int extras = 0;  // wides (1 + runs), the no-ball penalty (1), byes and leg byes
};

struct BatterCard {
  int runs = 0;
  int balls = 0;  // balls faced: legal balls and no-balls, never wides
  bool out = false;
};

enum class Outcome { InProgress, FirstTeamWon, SecondTeamWon, Tie };

struct Result {
  Outcome outcome = Outcome::InProgress;
  int margin = 0;  // FirstTeamWon: by runs; SecondTeamWon: by wickets in hand; otherwise 0
};

enum class EventKind { Ball, Wicket, OverEnd, InningsEnd, MatchEnd, Undo };

// What a listener is told. runs/wickets/balls are the innings' score AFTER the delivery.
// batter: for Ball the striker who faced it; for Wicket the batter who is out; otherwise empty.
struct Event {
  EventKind kind = EventKind::Ball;
  int innings = 0;
  int runs = 0;
  int wickets = 0;
  int balls = 0;
  std::string batter;
};

class ScoreListener {
 public:
  virtual ~ScoreListener() = default;
  virtual void onEvent(const Event& event) = 0;
};

// A limited-overs cricket match between team 0 and team 1, scored ball by ball. Single-threaded, deterministic; a refused
// call changes nothing.
//
// addPlayer(team, name): AlreadyStarted, InvalidInput (team not 0 or 1, name empty or longer than 32 characters),
//   DuplicatePlayer (in either team), TeamFull. The batting order is the order players were added.
// start(): AlreadyStarted, InvalidInput (a team has fewer than kMinPlayers). Team 0 bats first; its first two players open,
//   the first on strike.
// bowl(ball): NotStarted, MatchOver, InvalidInput. When the striker is out the next batter in the order takes their place
//   (at the same end). An innings ends when the batting team is all out (every player but one is out), when its overs
//   are used up, or, in the second innings, as soon as its runs pass the first innings' runs. Then team 1 bats with its
//   first two players. After the second innings the match is over.
//
// Listeners: subscribe(listener): InvalidInput (null), AlreadySubscribed. unsubscribe(listener): NotSubscribed. The match
//   does NOT keep listeners alive: a listener its owner has dropped is skipped. Each event goes to every listener, in
//   subscription order, before the next event is sent.
//   For every delivery, in this order: Ball; Wicket if the striker was out; OverEnd if it was the over's 6th legal ball;
//   InningsEnd if the innings ended; MatchEnd if the match ended. Every one of them carries the score after the delivery.
//
// result(): InProgress until the match is over. Then FirstTeamWon by (first runs - second runs) runs, SecondTeamWon by
//   (players in team 1 - 1 - wickets lost) wickets, or Tie on equal runs.
// score(innings): innings 0 or 1, zeros before it starts or for any other number. batter(name): zeros for a player who
//   has not batted or an unknown name. striker()/nonStriker(): empty before the start and after the match is over.
class Match {
 public:
  virtual ~Match() = default;
  virtual Status addPlayer(int team, const std::string& name) = 0;
  virtual Status start() = 0;
  virtual Status bowl(const Ball& ball) = 0;
  virtual Status subscribe(const std::shared_ptr<ScoreListener>& listener) = 0;
  virtual Status unsubscribe(const std::shared_ptr<ScoreListener>& listener) = 0;
  virtual Score score(int innings) const = 0;
  virtual BatterCard batter(const std::string& name) const = 0;
  virtual std::string striker() const = 0;
  virtual std::string nonStriker() const = 0;
  virtual Result result() const = 0;
};

// oversPerInnings is 1 to 50, otherwise nullptr.
std::unique_ptr<Match> makeMatch(int oversPerInnings);

}  // namespace cricket
