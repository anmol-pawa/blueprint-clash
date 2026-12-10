#pragma once
#include <cstddef>
#include <deque>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

#include "api.h"

namespace wf {

struct DefinitionCheck {
  DefinitionError error = DefinitionError::None;
  std::string where;
};

// The validated, immutable shape of a workflow: steps by index in definition order, with deduplicated edges.
// Built only from a definition that check() accepted.
class WorkflowGraph {
 public:
  explicit WorkflowGraph(std::vector<StepSpec> steps) : steps_(std::move(steps)) {
    for (std::size_t i = 0; i < steps_.size(); ++i) index_.emplace(steps_[i].name, i);
    children_.resize(steps_.size());
    parentCount_.assign(steps_.size(), 0);
    for (std::size_t child = 0; child < steps_.size(); ++child) {
      for (std::size_t parent : parentsOf(child)) {
        children_[parent].push_back(child);
        ++parentCount_[child];
      }
    }
  }

  std::size_t size() const { return steps_.size(); }
  const StepSpec& spec(std::size_t step) const { return steps_[step]; }
  const std::vector<std::size_t>& children(std::size_t step) const { return children_[step]; }
  std::size_t parentCount(std::size_t step) const { return parentCount_[step]; }

  // Every step that depends on `step`, directly or not, each once, nearest first.
  std::vector<std::size_t> downstreamOf(std::size_t step) const {
    std::vector<std::size_t> found;
    std::vector<bool> seen(steps_.size(), false);
    std::deque<std::size_t> todo(children_[step].begin(), children_[step].end());
    while (!todo.empty()) {
      const std::size_t next = todo.front();
      todo.pop_front();
      if (seen[next]) continue;
      seen[next] = true;
      found.push_back(next);
      todo.insert(todo.end(), children_[next].begin(), children_[next].end());
    }
    return found;
  }

  // The index of a step, or size() when there is no such step.
  std::size_t find(const std::string& name) const {
    const auto it = index_.find(name);
    return it == index_.end() ? steps_.size() : it->second;
  }

 private:
  // Distinct parents of a step, in the order they are first listed.
  std::vector<std::size_t> parentsOf(std::size_t child) const {
    std::vector<std::size_t> parents;
    std::unordered_set<std::size_t> seen;
    for (const auto& name : steps_[child].after) {
      const std::size_t parent = find(name);
      if (seen.insert(parent).second) parents.push_back(parent);
    }
    return parents;
  }

  std::vector<StepSpec> steps_;
  std::unordered_map<std::string, std::size_t> index_;
  std::vector<std::vector<std::size_t>> children_;
  std::vector<std::size_t> parentCount_;
};

}  // namespace wf
