#pragma once
#include <algorithm>
#include <memory>
#include <vector>

#include "api.h"

// Observer subject. Holds listeners weakly: the match never keeps a listener alive, and a dropped one is skipped.
class EventHub {
 public:
  cricket::Status subscribe(const std::shared_ptr<cricket::ScoreListener>& listener) {
    if (!listener) return cricket::Status::InvalidInput;
    prune();
    if (find(listener) != listeners_.end()) return cricket::Status::AlreadySubscribed;
    listeners_.push_back(listener);
    return cricket::Status::Ok;
  }

  cricket::Status unsubscribe(const std::shared_ptr<cricket::ScoreListener>& listener) {
    auto it = find(listener);
    if (!listener || it == listeners_.end()) return cricket::Status::NotSubscribed;
    listeners_.erase(it);
    return cricket::Status::Ok;
  }

  // Each event reaches every listener before the next one is sent. Iterates a copy, so a listener may unsubscribe.
  void publish(const std::vector<cricket::Event>& events) {
    const auto targets = listeners_;
    for (const auto& event : events) {
      for (const auto& weak : targets) {
        if (auto listener = weak.lock()) listener->onEvent(event);
      }
    }
  }

 private:
  using Entry = std::weak_ptr<cricket::ScoreListener>;

  std::vector<Entry>::iterator find(const std::shared_ptr<cricket::ScoreListener>& listener) {
    return std::find_if(listeners_.begin(), listeners_.end(), [&](const Entry& e) { return e.lock() == listener; });
  }
  void prune() {
    listeners_.erase(std::remove_if(listeners_.begin(), listeners_.end(), [](const Entry& e) { return e.expired(); }), listeners_.end());
  }

  std::vector<Entry> listeners_;
};
