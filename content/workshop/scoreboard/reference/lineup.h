#pragma once
#include <array>
#include <string>
#include <vector>

#include "api.h"

// The two teams and their batting orders. Frozen once the match starts.
class Lineup {
 public:
  static constexpr int kTeams = 2;

  bool contains(const std::string& name) const { return teamOf(name) >= 0; }

  int teamOf(const std::string& name) const {
    for (int team = 0; team < kTeams; ++team) {
      for (const auto& player : teams_[team]) {
        if (player == name) return team;
      }
    }
    return -1;
  }

  int size(int team) const { return static_cast<int>(teams_[team].size()); }
  bool isFull(int team) const { return size(team) >= cricket::kMaxPlayers; }
  void add(int team, const std::string& name) { teams_[team].push_back(name); }
  const std::vector<std::string>& order(int team) const { return teams_[team]; }

 private:
  std::array<std::vector<std::string>, kTeams> teams_;
};
