#include <memory>
#include <utility>
#include <vector>

#include "api_storm2.h"
#include "bp_test.h"

namespace {
class FakeClock : public pool::Clock {
 public:
  long long now() const override { return now_; }
  void advance(long long ticks) { now_ += ticks; }

 private:
  long long now_ = 1000;
};

// What the test can see of one connection after the pool has taken it.
struct ConnState {
  int id = 0;
  bool alive = true;
  bool closed = false;
};

class FakeConnection : public pool::Connection {
 public:
  explicit FakeConnection(std::shared_ptr<ConnState> state) : state_(std::move(state)) {}
  ~FakeConnection() override { state_->closed = true; }
  int id() const override { return state_->id; }
  bool isAlive() const override { return state_->alive; }

 private:
  std::shared_ptr<ConnState> state_;
};

class FakeFactory : public pool::ConnectionFactory {
 public:
  std::unique_ptr<pool::Connection> open() override {
    if (down) return nullptr;
    auto state = std::make_shared<ConnState>();
    state->id = static_cast<int>(made.size()) + 1;
    made.push_back(state);
    return std::make_unique<FakeConnection>(state);
  }
  int liveCount() const {
    int live = 0;
    for (const auto& s : made) live += s->closed ? 0 : 1;
    return live;
  }
  bool down = false;
  std::vector<std::shared_ptr<ConnState>> made;
};

int idOf(const std::unique_ptr<pool::Lease>& lease) { return lease ? lease->connection().id() : 0; }
}  // namespace

namespace {
struct Fixture {
  explicit Fixture(int minOpen, pool::Config config = {4, 100, 1000})
      : p(pool::makeWarmPool(clock, factory, config, 3, minOpen)) {}
  std::shared_ptr<FakeClock> clock = std::make_shared<FakeClock>();
  std::shared_ptr<FakeFactory> factory = std::make_shared<FakeFactory>();
  std::unique_ptr<pool::WaitingPool> p;
};
}  // namespace

TEST(Warm, RejectsABadFloor) {
  auto clock = std::make_shared<FakeClock>();
  auto factory = std::make_shared<FakeFactory>();
  EXPECT_TRUE(pool::makeWarmPool(clock, factory, {4, 100, 1000}, 3, -1) == nullptr);
  EXPECT_TRUE(pool::makeWarmPool(clock, factory, {4, 100, 1000}, 3, 5) == nullptr);
  EXPECT_TRUE(pool::makeWarmPool(clock, factory, {4, 100, 1000}, 0, 2) == nullptr);
  EXPECT_TRUE(pool::makeWarmPool(clock, factory, {4, 100, 1000}, 3, 4) != nullptr);
  EXPECT_TRUE(pool::makeWarmPool(clock, factory, {4, 100, 1000}, 3, 0) != nullptr);
}

TEST(Warm, MaintainOpensUpToTheFloor) {
  Fixture f(2);
  EXPECT_EQ(f.factory->made.size(), 0u);
  f.p->maintain();
  EXPECT_EQ(f.p->stats().idle, 2);
  f.p->maintain();
  EXPECT_EQ(f.factory->made.size(), 2u);
}

TEST(Warm, TheFloorCountsLentConnections) {
  Fixture f(2);
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  auto c = f.p->acquire();
  f.p->maintain();
  EXPECT_EQ(f.factory->made.size(), 3u);
  EXPECT_EQ(f.p->stats().idle, 0);
}

TEST(Warm, IdleTimeoutStopsAtTheFloorLongestIdleFirst) {
  Fixture f(2);
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  auto c = f.p->acquire();
  a.reset();
  f.clock->advance(10);
  c.reset();
  f.clock->advance(10);
  b.reset();
  f.clock->advance(200);  // all three idled out
  f.p->maintain();
  EXPECT_TRUE(f.factory->made[0]->closed);
  EXPECT_FALSE(f.factory->made[1]->closed);
  EXPECT_FALSE(f.factory->made[2]->closed);
  EXPECT_EQ(f.p->stats().idle, 2);
}

TEST(Warm, AcquireLendsAnIdledOutConnectionAtTheFloor) {
  Fixture f(1);
  f.p->maintain();
  f.clock->advance(500);
  auto a = f.p->acquire();
  EXPECT_EQ(idOf(a), 1);
  EXPECT_EQ(f.factory->made.size(), 1u);
}

TEST(Warm, LifetimeAndLivenessIgnoreTheFloor) {
  Fixture f(2, {4, 100, 300});
  f.p->maintain();
  f.clock->advance(300);
  f.p->maintain();  // both expired: closed, then replaced
  EXPECT_TRUE(f.factory->made[0]->closed);
  EXPECT_TRUE(f.factory->made[1]->closed);
  EXPECT_EQ(f.p->stats().idle, 2);
  ASSERT_EQ(f.factory->made.size(), 4u);
  f.factory->made[3]->alive = false;
  auto a = f.p->acquire();
  EXPECT_EQ(idOf(a), 3);
  EXPECT_TRUE(f.factory->made[3]->closed);
}

TEST(Warm, TopUpServesQueuedRequestsFirst) {
  Fixture f(2);
  f.factory->down = true;
  std::unique_ptr<pool::Lease> got;
  EXPECT_TRUE(f.p->acquireAsync(50, [&got](std::unique_ptr<pool::Lease> lease) { got = std::move(lease); }));
  f.factory->down = false;
  f.p->maintain();
  EXPECT_TRUE(got != nullptr);
  EXPECT_EQ(f.p->waiting(), 0);
  EXPECT_EQ(f.p->stats().leased + f.p->stats().idle, 2);
}

TEST(Warm, TopUpStopsWhenTheFactoryRefuses) {
  Fixture f(3);
  f.factory->down = true;
  f.p->maintain();
  EXPECT_EQ(f.p->stats().idle, 0);
  f.factory->down = false;
  f.p->maintain();
  EXPECT_EQ(f.p->stats().idle, 3);
}

TEST(Warm, ThePlainPoolsKeepNoFloor) {
  auto clock = std::make_shared<FakeClock>();
  auto factory = std::make_shared<FakeFactory>();
  auto plain = pool::makeWaitingPool(clock, factory, {4, 100, 1000}, 3);
  plain->maintain();
  EXPECT_EQ(factory->made.size(), 0u);
  auto a = plain->acquire();
  a.reset();
  clock->advance(100);
  plain->maintain();
  EXPECT_EQ(plain->stats().idle, 0);
}
