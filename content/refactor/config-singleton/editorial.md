# Editorial: singleton-riddled config

## The smell
`Config::instance()` is a global variable with a constructor. Calling it from inside `LoginGuard::attempt` hides a dependency: the constructor says the guard needs nothing, the method quietly reads process-wide state. Three costs follow.
- **Tests leak into each other.** The legacy `App` constructor has to wipe the globals so one test's settings do not survive into the next. Forget once, or run tests in parallel, and results depend on order.
- **No substitution.** A test cannot hand `LoginGuard` a fake log or a policy without going through the global, so every test of the guard is also a test of `Config` and `AuditLog`.
- **One per process, forever.** Two tenants with different lockout rules in one server cannot exist, because there is exactly one `Config`.

A Meyers singleton (a function-local static) is thread-safe to initialise since C++11, which is why it is the textbook form. That guarantee covers construction only; `load()` racing with `get()` is still a data race. Thread-safety was never the main complaint.

## Inject what you use, not what you could reach
The refactor is constructor injection with a **composition root**: one place (`App`) builds the objects and wires them; everything else receives its collaborators.
- `LoginGuard` needs two numbers, not a map of every setting, so it takes a `LoginPolicy`. Passing the whole `Config` would remove the global but keep the guard coupled to string keys it should not know about (interface segregation applied to data).
- Audit output goes through an `AuditSink` interface, so tests pass a spy and production can pass a file or a queue later.
- `App` reads the keys once, in its initialiser list. `loginPolicyFrom` is a free function so the key names and defaults live in one testable place.

## The safe sequence
1. Add `AuditSink` and `MemoryAudit`. Nothing uses them yet; compile.
2. Give `LoginGuard` the `(LoginPolicy, AuditSink&)` constructor and replace its global calls with members. `App` must now construct it: add a `MemoryAudit` member above the guard, and build the policy from the still-global config. Run the suite.
3. Same for `SessionStore`, moving the `session_ttl_seconds` read into `App`. Run the suite. (Skipping the move is the `dropped_setting` slip: the default is silently used.)
4. Make `Config` a value owned by `App`, then delete both `instance()` functions. The compiler lists every caller you missed, which is the point of doing this last.

## Design notes and trade-offs
- **References vs smart pointers.** The services hold `AuditSink&`: they use the sink, they do not own it, and `App` guarantees it outlives them by declaring it first (members are built in declaration order and destroyed in reverse). That is why `App`'s copy operations are deleted: a copied `App` would hold services pointing into the original. If a sink could be shared by objects with unrelated lifetimes, `std::shared_ptr<AuditSink>` is the honest alternative; `unique_ptr` fits when the service should own its sink outright.
- **Constructor parameters vs a context object.** Bundling everything into one `Services&` passed everywhere is a service locator: dependencies are hidden again, just one level down. Prefer a few explicit parameters; if a constructor grows past four or five, that is a sign the class does too much.
- **Read once vs read live.** Legacy re-read the config on every attempt; the refactor reads it at start-up. That is a real behaviour change if settings could be reloaded at run time. Here nothing reloads, so it is safe; with hot reload, inject a `std::function<LoginPolicy()>` or an observer instead of a snapshot, and say so in review.
- **When a global is fine.** Truly process-wide, stateless or write-only facilities (a logger configured once at start-up, a metrics registry) are often left global in production code. The bar is: does any test or second instance ever need a different one? Here the answer was yes twice.

## Over-applying it
Injecting `std::string` formatting helpers or a `Clock` into every class "for testability" when nothing varies them adds parameters without adding options. DI containers and framework-style wiring are rarely worth it in a C++ codebase of this size; a hand-written composition root is easier to read and fails at compile time.

## Interview signal
SDE II: replaces the `instance()` calls with constructor parameters and keeps the tests green. Senior: injects narrow dependencies (a policy, not the whole config), names `App` as the composition root, gets the member order and lifetime right, and notices that read-once changes reload semantics. Staff: talks about migrating a large codebase off a singleton incrementally (an injected parameter that defaults to the global, then removing callers team by team) and about multi-tenant hosting as the business reason.

## Follow-ups
- Settings can now change while the server runs. How does `LoginGuard` learn about a new lockout time without restarting?
- Two hundred classes call `Config::instance()`. Plan a migration that never breaks `main`.
- How would you test that the audit trail is written in order when sessions and logins happen on different threads?
