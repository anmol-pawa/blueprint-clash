#include <memory>
#include <utility>
#include <vector>

#include "api.h"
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
  explicit Fixture(pool::Config config = {2, 100, 1000}) : p(pool::makePool(clock, factory, config)) {}
  std::shared_ptr<FakeClock> clock = std::make_shared<FakeClock>();
  std::shared_ptr<FakeFactory> factory = std::make_shared<FakeFactory>();
  std::unique_ptr<pool::Pool> p;
};
}  // namespace

TEST(Factory, RejectsABadConfig) {
  auto clock = std::make_shared<FakeClock>();
  auto factory = std::make_shared<FakeFactory>();
  EXPECT_TRUE(pool::makePool(nullptr, factory, {2, 100, 1000}) == nullptr);
  EXPECT_TRUE(pool::makePool(clock, nullptr, {2, 100, 1000}) == nullptr);
  EXPECT_TRUE(pool::makePool(clock, factory, {0, 100, 1000}) == nullptr);
  EXPECT_TRUE(pool::makePool(clock, factory, {2, 0, 1000}) == nullptr);
  EXPECT_TRUE(pool::makePool(clock, factory, {2, 100, 0}) == nullptr);
  EXPECT_TRUE(pool::makePool(clock, factory, {2, 100, 1000}) != nullptr);
}

TEST(Acquire, OpensLazilyUpToMaxSize) {
  Fixture f;
  EXPECT_EQ(f.factory->made.size(), 0u);
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  EXPECT_EQ(idOf(a), 1);
  EXPECT_EQ(idOf(b), 2);
  EXPECT_TRUE(f.p->acquire() == nullptr);
  EXPECT_EQ(f.factory->made.size(), 2u);
  EXPECT_EQ(f.p->stats().leased, 2);
  EXPECT_EQ(f.p->stats().idle, 0);
}

TEST(Lease, DestroyingTheLeaseGivesTheConnectionBack) {
  Fixture f;
  auto a = f.p->acquire();
  a.reset();
  EXPECT_EQ(f.p->stats().idle, 1);
  EXPECT_EQ(f.p->stats().leased, 0);
  auto again = f.p->acquire();
  EXPECT_EQ(idOf(again), 1);
  EXPECT_EQ(f.factory->made.size(), 1u);
  EXPECT_EQ(f.factory->liveCount(), 1);
}

TEST(Acquire, ReusesTheMostRecentlyReturnedFirst) {
  Fixture f({3, 100, 1000});
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  auto c = f.p->acquire();
  a.reset();
  f.clock->advance(1);
  c.reset();
  f.clock->advance(1);
  b.reset();
  EXPECT_EQ(idOf(f.p->acquire()), 2);
  auto first = f.p->acquire();
  EXPECT_EQ(idOf(first), 2);
  auto second = f.p->acquire();
  EXPECT_EQ(idOf(second), 3);
}

TEST(Lease, ABrokenConnectionIsClosedNotKept) {
  Fixture f;
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  a->markBroken();
  a.reset();
  EXPECT_TRUE(f.factory->made[0]->closed);
  EXPECT_EQ(f.p->stats().idle, 0);
  EXPECT_EQ(f.p->stats().leased, 1);
  auto c = f.p->acquire();  // the broken one's slot is free again
  EXPECT_EQ(idOf(c), 3);
}

TEST(Acquire, AFactoryFailureTakesNoSlot) {
  Fixture f;
  f.factory->down = true;
  EXPECT_TRUE(f.p->acquire() == nullptr);
  EXPECT_TRUE(f.p->acquire() == nullptr);
  EXPECT_EQ(f.p->stats().leased, 0);
  f.factory->down = false;
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  EXPECT_TRUE(a != nullptr);
  EXPECT_TRUE(b != nullptr);
}

TEST(Acquire, ClosesADeadIdleConnectionAndTriesTheNext) {
  Fixture f({3, 100, 1000});
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  a.reset();
  b.reset();  // idle: 1 at the bottom, 2 on top
  f.factory->made[1]->alive = false;
  auto c = f.p->acquire();
  EXPECT_EQ(idOf(c), 1);
  EXPECT_TRUE(f.factory->made[1]->closed);
  f.factory->made[0]->alive = false;
  c.reset();
  auto d = f.p->acquire();  // the only idle one is dead too: open a fresh one
  EXPECT_EQ(idOf(d), 3);
  EXPECT_EQ(f.factory->liveCount(), 1);
}

TEST(Idle, AConnectionIdleForTheTimeoutIsClosedNotLent) {
  Fixture f;
  f.p->acquire();
  f.clock->advance(99);
  auto kept = f.p->acquire();
  EXPECT_EQ(idOf(kept), 1);
  kept.reset();
  f.clock->advance(100);
  auto fresh = f.p->acquire();
  EXPECT_EQ(idOf(fresh), 2);
  EXPECT_TRUE(f.factory->made[0]->closed);
}

TEST(Idle, MeasuredFromTheLastReturn) {
  Fixture f;
  auto a = f.p->acquire();
  f.clock->advance(500);  // lent for a long time
  a.reset();
  f.clock->advance(99);
  EXPECT_EQ(idOf(f.p->acquire()), 1);
}

TEST(Lifetime, AConnectionPastItsLifetimeIsClosedWhenGivenBack) {
  Fixture f({2, 100, 300});
  auto a = f.p->acquire();
  f.clock->advance(299);
  a.reset();
  EXPECT_EQ(f.p->stats().idle, 1);
  auto b = f.p->acquire();
  EXPECT_EQ(idOf(b), 1);
  f.clock->advance(1);
  b.reset();
  EXPECT_TRUE(f.factory->made[0]->closed);
  EXPECT_EQ(f.p->stats().idle, 0);
}

TEST(Lifetime, AnIdleConnectionPastItsLifetimeIsNotLent) {
  Fixture f({2, 100, 300});
  auto a = f.p->acquire();
  f.clock->advance(250);
  a.reset();
  f.clock->advance(50);  // idle for 50 only, but 300 old
  auto b = f.p->acquire();
  EXPECT_EQ(idOf(b), 2);
  EXPECT_TRUE(f.factory->made[0]->closed);
}

TEST(Maintain, ClosesIdleConnectionsPastEitherLimit) {
  Fixture f({4, 100, 300});
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  auto c = f.p->acquire();
  auto d = f.p->acquire();
  a.reset();  // will idle out
  f.clock->advance(60);
  b.reset();  // fresh when maintain() runs
  f.clock->advance(40);
  f.p->maintain();
  EXPECT_TRUE(f.factory->made[0]->closed);
  EXPECT_FALSE(f.factory->made[1]->closed);
  EXPECT_EQ(f.p->stats().idle, 1);
  f.clock->advance(200);  // 300 old now; c is still lent and must not be touched
  d.reset();
  f.p->maintain();
  EXPECT_TRUE(f.factory->made[1]->closed);
  EXPECT_FALSE(f.factory->made[2]->closed);
  EXPECT_EQ(f.p->stats().idle, 0);
  EXPECT_EQ(f.p->stats().leased, 1);
}

TEST(Ownership, DestroyingThePoolClosesIdleConnections) {
  Fixture f;
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  a.reset();
  f.p.reset();
  EXPECT_TRUE(f.factory->made[0]->closed);
  EXPECT_FALSE(f.factory->made[1]->closed);
  b.reset();  // the lease outlives its pool: the connection just closes
  EXPECT_EQ(f.factory->liveCount(), 0);
}
