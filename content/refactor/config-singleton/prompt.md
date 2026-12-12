# Singleton-riddled config

The login service started small: a `Config` everyone could reach with `Config::instance()`, and an `AuditLog` the same way. It was convenient until the test suite needed different settings per test, then until the team tried to host two tenants in one process. Every service reads the globals from inside its methods, so nothing in a constructor tells you what a class depends on, and nothing lets a test hand it a fake. Senior Review flags both `instance()` functions.

**Your goal:** inject what each class uses. The hidden goal tests build the services directly:

```cpp
class Config {                       // a value now: no instance()
 public:
  explicit Config(std::map<std::string, int> values);
  int get(const std::string& key, int fallback) const;
};

class AuditSink {                    // where audit lines go
 public:
  virtual ~AuditSink() = default;
  virtual void record(const std::string& line) = 0;
};

struct LoginPolicy { int maxFailures = 3; long long lockoutSeconds = 60; };
LoginPolicy loginPolicyFrom(const Config& config);   // old keys, old defaults

LoginGuard(LoginPolicy policy, AuditSink& audit);
SessionStore(long long ttlSeconds, AuditSink& audit);
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green: the lockout rules, the defaults (3 failures, 60 s lockout, 900 s sessions), numbered tokens and one audit trail in order.
- Keep the file name `auth.h` and the `App` class with `App(settings)`, `guard()`, `sessions()` and `audit()`.
- Hidden goal tests pass a spy `AuditSink` and a hand-made `LoginPolicy` straight to the services, check that `Config` has no `instance()`, and build two `App`s side by side that must not share settings or audit lines.
- You are scored on the suite staying green, the goal tests, the `singleton-instance` findings removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
