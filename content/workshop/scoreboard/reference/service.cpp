#include "match_impl.h"

namespace {
constexpr int kMaxOvers = 50;
bool validOvers(int overs) { return overs >= 1 && overs <= kMaxOvers; }
}  // namespace

std::unique_ptr<cricket::Match> cricket::makeMatch(int oversPerInnings) {
  if (!validOvers(oversPerInnings)) return nullptr;
  return std::make_unique<MatchImpl>(oversPerInnings, std::make_unique<NoBowlerNeeded>());
}

std::unique_ptr<cricket::BowlingMatch> cricket::makeBowlingMatch(int oversPerInnings) {
  if (!validOvers(oversPerInnings)) return nullptr;
  return std::make_unique<MatchImpl>(oversPerInnings, std::make_unique<ChosenBowlerNeeded>());
}

std::unique_ptr<cricket::CorrectableMatch> cricket::makeCorrectableMatch(int oversPerInnings) {
  if (!validOvers(oversPerInnings)) return nullptr;
  return std::make_unique<MatchImpl>(oversPerInnings, std::make_unique<ChosenBowlerNeeded>());
}
