import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "config-singleton",
  title: "Singleton-riddled config: inject what you use",
  goal: "Remove the `Config::instance()` and `AuditLog::instance()` globals. `Config` becomes a plain value, audit lines go to an `AuditSink` interface, and `LoginGuard` and `SessionStore` receive exactly what they use (a `LoginPolicy` or a TTL, plus the sink) through their constructors. `App` becomes the composition root that builds and wires them. Keep every existing test green.",
  concepts: ["dependency injection", "composition root", "Singleton costs", "interface segregation", "constructor injection", "reference members and lifetimes"],
  targets: ["singleton-instance"],
  hints: [
    "Find every line that says `::instance()`. Each one is a dependency the class hides from its constructor. Write down, per class, what it actually reads: `LoginGuard` needs two numbers and somewhere to write; `SessionStore` needs one number and somewhere to write.",
    "Turn `Config` into a value with a public constructor and delete `instance()`. Add an `AuditSink` interface (virtual destructor, `record`) and a `MemoryAudit` that keeps the lines. Give `LoginGuard` a constructor `(LoginPolicy, AuditSink&)` and `SessionStore` a constructor `(long long ttlSeconds, AuditSink&)`.",
    "`App` owns a `Config`, a `MemoryAudit`, a `LoginGuard` and a `SessionStore`, declared in that order so the audit exists before the services that hold a reference to it. Build the policy with a free `loginPolicyFrom(const Config&)` that keeps the old defaults (3 and 60), read `session_ttl_seconds` (default 900) in `App`'s initialiser list, and make `audit()` return the `MemoryAudit` lines. Delete `App`'s copy operations: the services point into it.",
  ],
  wrong: [
    { dir: "split_audit", fails: "behaviour", failingTests: ["Audit.RecordsEveryEventInOrder"], reason: "Gives each service its own `MemoryAudit` (\"no more sharing\") and returns only the guard's from `App::audit()`. Removing a global is not the same as removing sharing: the app wants one trail, in order, so the composition root must hand the same sink to both services. Session lines vanish from the audit." },
    { dir: "dropped_setting", fails: "behaviour", failingTests: ["Sessions.TtlComesFromSettings"], reason: "The TTL lookup used to live inside `open()`; when the global call was deleted, nobody moved the `session_ttl_seconds` read to the composition root, so every store gets the 900-second default. Hidden reads are easy to lose, which is the argument for making them visible." },
    { dir: "global_sink_kept", fails: "goal", failingTests: ["Goal.TwoAppsDoNotShareState"], reason: "Injects the sink into the services but has `App` fetch it from a function-local static, so the Singleton has only moved. A single app passes every old test; two apps in one process (two tenants, or two tests running together) write into one trail, and constructing the second wipes the first one's history." },
  ],
};
