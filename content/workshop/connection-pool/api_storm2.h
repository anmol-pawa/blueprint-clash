#pragma once
// Change Storm 2 keeps a pool warm. Everything from api.h and api_storm1.h still holds.
#include "api_storm1.h"

namespace pool {

// Like makeWaitingPool(), with a floor of minOpen open connections (idle and lent together):
// - The idle timeout never closes a connection when that would leave fewer than minOpen open: acquire() lends such a
//   connection (if it passes isAlive()) and maintain() keeps it. maintain() closes idled-out connections longest idle
//   first, so the ones it keeps are the most recently used.
// - maxLifetime and isAlive() ignore the floor: an old or dead connection is always closed.
// - maintain() then opens new connections until minOpen are open or the factory refuses; queued requests get them
//   first. Nothing is opened at construction: the first maintain() warms the pool.
// Returns nullptr when makeWaitingPool() would, or minOpen < 0 or minOpen > maxSize.
std::unique_ptr<WaitingPool> makeWarmPool(std::shared_ptr<Clock> clock, std::shared_ptr<ConnectionFactory> factory,
                                          Config config, int maxWaiters, int minOpen);

}  // namespace pool
