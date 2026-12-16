#include <string>
#include <type_traits>
#include <utility>
#include <vector>
#include "bp_test.h"
#include "stock.h"

namespace {
// Detects the old single-listener callback slots on the room.
template <class T, class = void>
struct HasChangeSlot : std::false_type {};
template <class T>
struct HasChangeSlot<T, std::void_t<decltype(std::declval<T&>().onChange)>> : std::true_type {};
template <class T, class = void>
struct HasLowSlot : std::false_type {};
template <class T>
struct HasLowSlot<T, std::void_t<decltype(std::declval<T&>().onLow)>> : std::true_type {};
template <class T, class = void>
struct HasOutSlot : std::false_type {};
template <class T>
struct HasOutSlot<T, std::void_t<decltype(std::declval<T&>().onOut)>> : std::true_type {};
template <class T, class = void>
struct HasBackSlot : std::false_type {};
template <class T>
struct HasBackSlot<T, std::void_t<decltype(std::declval<T&>().onBack)>> : std::true_type {};

// A listener the room has never heard of: it writes "<name>:<sku> <before>-><after>" to a shared transcript.
class Recorder : public StockObserver {
 public:
  Recorder(std::string name, std::vector<std::string>& transcript) : name_(std::move(name)), transcript_(transcript) {}
  void onLevelChanged(const LevelChange& change) override {
    transcript_.push_back(name_ + ":" + change.sku + " " + std::to_string(change.before) + "->" + std::to_string(change.after));
  }

 private:
  std::string name_;
  std::vector<std::string>& transcript_;
};

// Leaves the room the first time it is told anything.
class Leaver : public StockObserver {
 public:
  Leaver(StockRoom& room, std::vector<std::string>& transcript) : room_(room), transcript_(transcript) {}
  void onLevelChanged(const LevelChange& change) override {
    transcript_.push_back("leaver:" + change.sku);
    room_.unsubscribe(*this);
  }

 private:
  StockRoom& room_;
  std::vector<std::string>& transcript_;
};
}  // namespace

TEST(Goal, TheRoomHasNoCallbackSlots) {
  EXPECT_FALSE(HasChangeSlot<StockRoom>::value);
  EXPECT_FALSE(HasLowSlot<StockRoom>::value);
  EXPECT_FALSE(HasOutSlot<StockRoom>::value);
  EXPECT_FALSE(HasBackSlot<StockRoom>::value);
  EXPECT_TRUE((std::is_base_of<StockObserver, AlertBoard>::value));
  EXPECT_TRUE((std::is_base_of<StockObserver, ReorderPlanner>::value));
  EXPECT_TRUE((std::is_base_of<StockObserver, AuditLog>::value));
  EXPECT_TRUE(std::has_virtual_destructor<StockObserver>::value);
}

TEST(Goal, ALevelChangeClassifiesItself) {
  EXPECT_TRUE((LevelChange{"bolt", 6, 3, 4, true}.becameLow()));
  EXPECT_TRUE((LevelChange{"bolt", 5, 4, 4, true}.becameLow()));   // the threshold itself counts as low
  EXPECT_FALSE((LevelChange{"bolt", 4, 3, 4, true}.becameLow()));  // already low: no second alert
  EXPECT_TRUE((LevelChange{"bolt", 6, 0, 4, true}.ranOut()));
  EXPECT_FALSE((LevelChange{"bolt", 6, 0, 4, true}.becameLow()));  // out wins over low
  EXPECT_FALSE((LevelChange{"bolt", 0, 0, 4, true}.ranOut()));
  EXPECT_TRUE((LevelChange{"bolt", 4, 5, 4, true}.cameBack()));
  EXPECT_FALSE((LevelChange{"bolt", 0, 4, 4, true}.cameBack()));
  EXPECT_TRUE((LevelChange{"pin", 0, 1, 0, true}.cameBack()));
  EXPECT_FALSE((LevelChange{"pin", 2, 1, 0, true}.becameLow()));
  EXPECT_FALSE((LevelChange{"pin", 0, 5, 0, false}.cameBack()));  // a first delivery is not a comeback
}

TEST(Goal, ANewListenerNeedsNoEditsToTheRoom) {
  std::vector<std::string> transcript;
  Recorder first("a", transcript);
  Recorder second("b", transcript);
  StockRoom room;
  room.subscribe(first);
  room.subscribe(second);
  room.receive("bolt", 3);
  EXPECT_TRUE(room.pick("bolt", 1));
  EXPECT_FALSE(room.pick("bolt", 9));
  const std::vector<std::string> expected{"a:bolt 0->3", "b:bolt 0->3", "a:bolt 3->2", "b:bolt 3->2"};
  EXPECT_TRUE(transcript == expected);
}

TEST(Goal, UnsubscribedListenersHearNothing) {
  std::vector<std::string> transcript;
  Recorder first("a", transcript);
  Recorder second("b", transcript);
  StockRoom room;
  room.subscribe(first);
  room.subscribe(second);
  room.unsubscribe(first);
  room.unsubscribe(first);  // leaving twice is harmless
  room.receive("nut", 2);
  const std::vector<std::string> expected{"b:nut 0->2"};
  EXPECT_TRUE(transcript == expected);
}

TEST(Goal, SubscribingTwiceDeliversOnce) {
  std::vector<std::string> transcript;
  Recorder only("a", transcript);
  StockRoom room;
  room.subscribe(only);
  room.subscribe(only);
  room.receive("nut", 1);
  EXPECT_EQ(transcript.size(), static_cast<std::size_t>(1));
}

TEST(Goal, AListenerMayLeaveDuringANotification) {
  std::vector<std::string> transcript;
  StockRoom room;
  Leaver leaver(room, transcript);
  Recorder after("b", transcript);
  room.subscribe(leaver);
  room.subscribe(after);
  room.receive("bolt", 2);
  room.receive("bolt", 1);
  const std::vector<std::string> expected{"leaver:bolt", "b:bolt 0->2", "b:bolt 2->3"};
  EXPECT_TRUE(transcript == expected);
}
