// Sessions and tokens (CURRICULUM H9): how often somebody has to ask the login service, and how long a locked account can
// go on. A signed token and a cached session are the same thing here: a copy of the answer "this user may", which is good
// for a fixed time. Assumes that each user sends requests at random (Poisson), spread evenly over the places that keep a copy.

/**
 * Questions to the login service per second, over all users.
 * A copy is fetched by the first request that finds none, and is used for `hold` seconds. So each copy is renewed every
 * hold + 1/rate seconds on average (the wait for the next request), which gives rate / (1 + rate × hold) per copy.
 */
export function loginCalls(s: { users: number; requestsPerUser: number; hold: number; copies?: number }): number {
  const { users, requestsPerUser, hold, copies = 1 } = s;
  if (!(users > 0) || !(requestsPerUser > 0) || !(hold >= 0) || !Number.isInteger(copies) || copies < 1) throw new RangeError("bad session spec");
  const perCopy = requestsPerUser / copies;
  return (users * copies * perCopy) / (1 + perCopy * hold);
}

/**
 * Entries on a deny list that keeps each locked token until it would have run out by itself. Tokens are locked at a random
 * moment of their life, so half of it is left on average (Little's law).
 */
export const denyListSize = (locksPerSecond: number, lifetime: number) => (locksPerSecond * lifetime) / 2;
