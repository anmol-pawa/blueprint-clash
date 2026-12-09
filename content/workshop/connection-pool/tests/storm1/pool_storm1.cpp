#include <memory>
#include <utility>
#include <vector>

#include "api_storm1.h"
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

}  // namespace

namespace {
// Records what each queued request was answered with: a connection id, -1 for nullptr, 0 while unanswered.
struct Inbox {
  std::vector<int> answers;
  std::vector<std::unique_ptr<pool::Lease>> kept;

  pool::Waiter keep(int slot) {
    return [this, slot](std::unique_ptr<pool::Lease> lease) {
      answers[slot] = lease ? lease->connection().id() : -1;
      kept.push_back(std::move(lease));
    };
  }
  pool::Waiter drop(int slot) {
    return [this, slot](std::unique_ptr<pool::Lease> lease) { answers[slot] = lease ? lease->connection().id() : -1; };
  }
};

struct Fixture {
  explicit Fixture(pool::Config config = {2, 100, 1000}, int maxWaiters = 3)
      : p(pool::makeWaitingPool(clock, factory, config, maxWaiters)) {
    inbox.answers.assign(8, 0);
  }
  std::shared_ptr<FakeClock> clock = std::make_shared<FakeClock>();
  std::shared_ptr<FakeFactory> factory = std::make_shared<FakeFactory>();
  std::unique_ptr<pool::WaitingPool> p;
  Inbox inbox;
};
}  // namespace

TEST(Waiting, RejectsABadConfigOrRequest) {
  auto clock = std::make_shared<FakeClock>();
  auto factory = std::make_shared<FakeFactory>();
  EXPECT_TRUE(pool::makeWaitingPool(clock, factory, {2, 100, 1000}, 0) == nullptr);
  EXPECT_TRUE(pool::makeWaitingPool(clock, factory, {0, 100, 1000}, 3) == nullptr);
  Fixture f;
  EXPECT_FALSE(f.p->acquireAsync(0, f.inbox.keep(0)));
  EXPECT_FALSE(f.p->acquireAsync(10, pool::Waiter()));
  EXPECT_EQ(f.inbox.answers[0], 0);
}

TEST(Waiting, ServedAtOnceWhenAConnectionIsFree) {
  Fixture f;
  EXPECT_TRUE(f.p->acquireAsync(10, f.inbox.keep(0)));
  EXPECT_EQ(f.inbox.answers[0], 1);
  EXPECT_EQ(f.p->waiting(), 0);
  EXPECT_EQ(f.p->stats().leased, 1);
}

TEST(Waiting, AGivenBackConnectionGoesToTheOldestRequest) {
  Fixture f;
  auto a = f.p->acquire();
  auto b = f.p->acquire();
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(0)));
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(1)));
  EXPECT_EQ(f.p->waiting(), 2);
  b.reset();
  EXPECT_EQ(f.inbox.answers[0], 2);
  EXPECT_EQ(f.inbox.answers[1], 0);
  a.reset();
  EXPECT_EQ(f.inbox.answers[1], 1);
  EXPECT_EQ(f.p->waiting(), 0);
  EXPECT_EQ(f.p->stats().idle, 0);
  EXPECT_EQ(f.p->stats().leased, 2);
}

TEST(Waiting, NoJumpingTheQueue) {
  Fixture f;
  f.factory->down = true;
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(0)));  // room, but the database refuses: queued
  EXPECT_EQ(f.p->waiting(), 1);
  f.factory->down = false;
  EXPECT_TRUE(f.p->acquire() == nullptr);
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(1)));  // queued behind the first, not served first
  EXPECT_EQ(f.inbox.answers[1], 0);
  f.p->maintain();
  EXPECT_EQ(f.inbox.answers[0], 1);
  EXPECT_EQ(f.inbox.answers[1], 2);
}

TEST(Waiting, TimesOutAtTheDeadline) {
  Fixture f({1, 100, 1000});
  auto a = f.p->acquire();
  EXPECT_TRUE(f.p->acquireAsync(20, f.inbox.keep(0)));
  f.clock->advance(19);
  f.p->maintain();
  EXPECT_EQ(f.inbox.answers[0], 0);
  EXPECT_EQ(f.p->waiting(), 1);
  f.clock->advance(1);
  f.p->maintain();
  EXPECT_EQ(f.inbox.answers[0], -1);
  EXPECT_EQ(f.p->waiting(), 0);
}

TEST(Waiting, OverdueRequestsAreAnsweredBeforeAHandOff) {
  Fixture f({1, 100, 1000});
  auto a = f.p->acquire();
  EXPECT_TRUE(f.p->acquireAsync(10, f.inbox.keep(0)));
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(1)));
  f.clock->advance(30);
  a.reset();
  EXPECT_EQ(f.inbox.answers[0], -1);
  EXPECT_EQ(f.inbox.answers[1], 1);
}

TEST(Waiting, RefusesBeyondMaxWaiters) {
  Fixture f({1, 100, 1000}, 2);
  auto a = f.p->acquire();
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(0)));
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(1)));
  EXPECT_FALSE(f.p->acquireAsync(50, f.inbox.keep(2)));
  EXPECT_EQ(f.p->waiting(), 2);
  EXPECT_EQ(f.inbox.answers[2], 0);
}

TEST(Waiting, ABrokenConnectionGivenBackOpensAFreshOneForTheQueue) {
  Fixture f({1, 100, 1000});
  auto a = f.p->acquire();
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(0)));
  a->markBroken();
  a.reset();
  EXPECT_TRUE(f.factory->made[0]->closed);
  EXPECT_EQ(f.inbox.answers[0], 2);
}

TEST(Waiting, ARequestMayDropItsLeaseAtOnce) {
  Fixture f({1, 100, 1000});
  auto a = f.p->acquire();
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.drop(0)));
  EXPECT_TRUE(f.p->acquireAsync(50, f.inbox.keep(1)));
  a.reset();
  EXPECT_EQ(f.inbox.answers[0], 1);
  EXPECT_EQ(f.inbox.answers[1], 1);
  EXPECT_EQ(f.p->stats().leased, 1);
  EXPECT_EQ(f.p->waiting(), 0);
  EXPECT_EQ(f.factory->made.size(), 1u);
}
