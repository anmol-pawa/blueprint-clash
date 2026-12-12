#include <memory>
#include <string>
#include <type_traits>
#include <utility>
#include "bp_test.h"
#include "canvas.h"

namespace {
// Counts live instances, so a test can see exactly when the canvas frees what it owns.
int liveProbes = 0;

class Probe final : public Shape {
 public:
  Probe() { ++liveProbes; }
  Probe(const Probe&) = delete;
  Probe& operator=(const Probe&) = delete;
  ~Probe() override { --liveProbes; }
  long long area() const override { return 1; }
  std::string describe() const override { return "probe"; }
};
}  // namespace

TEST(Goal, FactoryReturnsAnOwner) {
  EXPECT_TRUE((std::is_same<decltype(makeShape("")), std::unique_ptr<Shape>>::value));
  EXPECT_TRUE(makeShape("nope") == nullptr);
  EXPECT_EQ(makeShape("square 3")->area(), 9LL);
}

TEST(Goal, DestroyingTheCanvasFreesEverything) {
  liveProbes = 0;
  {
    Canvas canvas;
    canvas.add(std::make_unique<Probe>());
    canvas.add(std::make_unique<Probe>());
    EXPECT_EQ(liveProbes, 2);
  }
  EXPECT_EQ(liveProbes, 0);
}

TEST(Goal, RemoveAndReplaceFreeWhatTheyDrop) {
  liveProbes = 0;
  Canvas canvas;
  canvas.add(std::make_unique<Probe>());
  canvas.add(std::make_unique<Probe>());
  canvas.add(std::make_unique<Probe>());
  canvas.remove(0);
  EXPECT_EQ(liveProbes, 2);
  EXPECT_TRUE(canvas.replace(0, std::make_unique<Probe>()));
  EXPECT_EQ(liveProbes, 2);
  EXPECT_FALSE(canvas.replace(9, std::make_unique<Probe>()));
  EXPECT_EQ(liveProbes, 2);
  canvas.clear();
  EXPECT_EQ(liveProbes, 0);
}

TEST(Goal, CanvasIsMoveOnly) {
  EXPECT_FALSE(std::is_copy_constructible<Canvas>::value);
  EXPECT_FALSE(std::is_copy_assignable<Canvas>::value);
  EXPECT_TRUE(std::is_nothrow_move_constructible<Canvas>::value);
  liveProbes = 0;
  Canvas first;
  first.add(std::make_unique<Probe>());
  Canvas second(std::move(first));
  EXPECT_EQ(second.size(), static_cast<std::size_t>(1));
  EXPECT_EQ(liveProbes, 1);
  second = Canvas();
  EXPECT_EQ(liveProbes, 0);
}

TEST(Goal, TakeHandsOwnershipBack) {
  EXPECT_TRUE((std::is_same<decltype(std::declval<Canvas&>().take(0)), std::unique_ptr<Shape>>::value));
  liveProbes = 0;
  Canvas canvas;
  canvas.load({"square 2"});
  canvas.add(std::make_unique<Probe>());
  auto taken = canvas.take(1);
  EXPECT_EQ(canvas.describe(), std::string("square 2"));
  EXPECT_EQ(taken->describe(), std::string("probe"));
  EXPECT_EQ(liveProbes, 1);
  taken.reset();
  EXPECT_EQ(liveProbes, 0);
  EXPECT_TRUE(canvas.take(5) == nullptr);
}
