#pragma once
#include <cstddef>
#include <deque>
#include <string>
#include <unordered_set>
#include <vector>

#include "workflow_graph.h"

namespace wf {

// Validates a definition in the written order: each step on its own, then the names it depends on, then the shape.
class DefinitionChecker {
 public:
  static DefinitionCheck check(const std::vector<StepSpec>& steps) {
    DefinitionCheck result = checkSteps(steps);
    if (result.error == DefinitionError::None) result = checkDependencies(steps);
    if (result.error == DefinitionError::None) result = checkAcyclic(WorkflowGraph(steps));
    return result;
  }

 private:
  static DefinitionCheck checkSteps(const std::vector<StepSpec>& steps) {
    std::unordered_set<std::string> names;
    for (const auto& step : steps) {
      if (step.name.empty() || step.maxAttempts < 1 || step.retryDelay < 0) return {DefinitionError::BadStep, step.name};
      if (!names.insert(step.name).second) return {DefinitionError::DuplicateStep, step.name};
    }
    return {};
  }

  static DefinitionCheck checkDependencies(const std::vector<StepSpec>& steps) {
    std::unordered_set<std::string> names;
    for (const auto& step : steps) names.insert(step.name);
    for (const auto& step : steps) {
      for (const auto& parent : step.after) {
        if (names.count(parent) == 0) return {DefinitionError::UnknownDependency, step.name};
      }
    }
    return {};
  }

  // Kahn's algorithm: peel off steps whose parents are all peeled. Whatever is left sits on a cycle or downstream
  // of one, and every leftover step has a leftover parent, so walking parents size() times lands on a cycle.
  static DefinitionCheck checkAcyclic(const WorkflowGraph& graph) {
    std::vector<std::size_t> left(graph.size());
    std::deque<std::size_t> free;
    for (std::size_t i = 0; i < graph.size(); ++i) {
      left[i] = graph.parentCount(i);
      if (left[i] == 0) free.push_back(i);
    }
    while (!free.empty()) {
      const std::size_t step = free.front();
      free.pop_front();
      for (std::size_t child : graph.children(step)) {
        if (--left[child] == 0) free.push_back(child);
      }
    }
    for (std::size_t i = 0; i < graph.size(); ++i) {
      if (left[i] > 0) return {DefinitionError::Cycle, graph.spec(onCycleFrom(graph, left, i)).name};
    }
    return {};
  }

  static std::size_t onCycleFrom(const WorkflowGraph& graph, const std::vector<std::size_t>& left, std::size_t step) {
    for (std::size_t hop = 0; hop < graph.size(); ++hop) step = leftoverParent(graph, left, step);
    return step;
  }

  static std::size_t leftoverParent(const WorkflowGraph& graph, const std::vector<std::size_t>& left, std::size_t step) {
    for (const auto& name : graph.spec(step).after) {
      const std::size_t parent = graph.find(name);
      if (left[parent] > 0) return parent;
    }
    return step;  // unreachable for a leftover step
  }
};

}  // namespace wf
