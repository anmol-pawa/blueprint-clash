#pragma once
// Public API for the Connection pool problem. The hidden tests only use what is declared here.
// You implement pool::makePool() (in any of your .cpp files); everything behind it is your design.
#include <memory>

namespace pool {

// A source of time in whole ticks (think milliseconds). It never goes backwards.
class Clock {
 public:
  virtual ~Clock() = default;
  virtual long long now() const = 0;
};

// One open database connection. Destroying it closes it.
class Connection {
 public:
  virtual ~Connection() = default;
  virtual int id() const = 0;
  // A cheap liveness check (think "SELECT 1"). False means the server has dropped the connection.
  virtual bool isAlive() const = 0;
};

// Opens connections. Returns nullptr when the database refuses (it is down, or out of connections).
class ConnectionFactory {
 public:
  virtual ~ConnectionFactory() = default;
  virtual std::unique_ptr<Connection> open() = 0;
};

// A borrowed connection. Destroying the lease gives the connection back to the pool. A lease may outlive its pool:
// destroying it then simply closes the connection.
class Lease {
 public:
  virtual ~Lease() = default;
  virtual Connection& connection() = 0;
  // The caller saw the connection fail: when the lease is destroyed, close the connection instead of keeping it.
  virtual void markBroken() = 0;
};

// maxSize      the most connections open at once, lent and idle together.
// idleTimeout  a connection that has sat idle this many ticks since it was last given back is closed, not lent.
// maxLifetime  a connection this many ticks old (since it was opened) is closed, not lent or kept.
struct Config {
  int maxSize = 0;
  long long idleTimeout = 0;
  long long maxLifetime = 0;
};

struct Stats {
  int idle = 0;    // open connections waiting in the pool
  int leased = 0;  // connections currently lent out
};

// A pool of database connections.
//
// acquire(): idle connections are tried most recently given back first. A candidate is closed and the next one tried
//   when it is past maxLifetime, has been idle for idleTimeout or more, or fails isAlive(). With no usable idle
//   connection, a new one is opened if fewer than maxSize are open; otherwise, or if the factory refuses, the answer
//   is nullptr. Nothing is opened before it is needed.
// Giving back (destroying the lease): the connection is closed if it was marked broken or is past maxLifetime;
//   otherwise it becomes idle as of that tick.
// maintain(): the caller's housekeeping timer. Closes every idle connection that is past maxLifetime or has been
//   idle for idleTimeout or more. Lent connections are never touched.
// Destroying the pool closes its idle connections.
class Pool {
 public:
  virtual ~Pool() = default;
  virtual std::unique_ptr<Lease> acquire() = 0;
  virtual void maintain() = 0;
  virtual Stats stats() const = 0;
};

// Returns nullptr when the clock or factory is null, or maxSize, idleTimeout or maxLifetime is not positive.
std::unique_ptr<Pool> makePool(std::shared_ptr<Clock> clock, std::shared_ptr<ConnectionFactory> factory, Config config);

}  // namespace pool
