#pragma once
#include "api.h"

// The Laws as they apply to one delivery, as pure functions. Everything that adds up runs, balls or strike asks here.
class DeliveryRules {
 public:
  static constexpr int kMaxRuns = 6;

  static bool isValid(const cricket::Ball& ball) {
    if (ball.runs < 0 || ball.runs > kMaxRuns) return false;
    if (isBye(ball) && ball.runs == 0) return false;
    return !ball.wicket || (ball.extra == cricket::Extra::None && ball.runs == 0);
  }
  static bool isLegal(const cricket::Ball& ball) { return ball.extra != cricket::Extra::Wide && ball.extra != cricket::Extra::NoBall; }
  static bool isFaced(const cricket::Ball& ball) { return ball.extra != cricket::Extra::Wide; }
  static int penalty(const cricket::Ball& ball) { return isLegal(ball) ? 0 : 1; }
  static int teamRuns(const cricket::Ball& ball) { return ball.runs + penalty(ball); }
  static int batterRuns(const cricket::Ball& ball) {
    return ball.extra == cricket::Extra::None || ball.extra == cricket::Extra::NoBall ? ball.runs : 0;
  }
  static int extras(const cricket::Ball& ball) { return teamRuns(ball) - batterRuns(ball); }
  static int bowlerRuns(const cricket::Ball& ball) { return isBye(ball) ? 0 : teamRuns(ball); }
  // The penalty run of a wide or no-ball is not run, so only `runs` decides whether the batters crossed.
  static bool crossed(const cricket::Ball& ball) { return ball.runs % 2 == 1; }

 private:
  static bool isBye(const cricket::Ball& ball) { return ball.extra == cricket::Extra::Bye || ball.extra == cricket::Extra::LegBye; }
};
