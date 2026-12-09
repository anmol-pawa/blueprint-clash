# Circuit breaker library

One of your services calls a payment provider that sometimes falls over for a few minutes. When it does, every request thread waits for a timeout, the thread pool fills up and your whole service goes down with it. You are writing the small in-process library that stops calling a dependency that is clearly failing, and checks now and then whether it has recovered.

What you know so far:

- Before each call the caller asks the breaker for permission; after the call it reports whether it worked.
- After enough failures the breaker stops letting calls through for a while, then lets a few test calls through to see whether the dependency is back.
- The library must not read the system clock itself: time arrives through a `Clock` the caller supplies.

Your task: design and implement it behind the `cb::CircuitBreaker` interface in `api.h`. The hidden tests call only that interface. Ask the interviewer questions first: "which reports count, and when exactly does the state change?" is where first drafts go wrong.
