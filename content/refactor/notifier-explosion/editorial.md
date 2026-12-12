# Editorial: notification inheritance explosion

## The smell
Every subclass in the ladder overrides `send`, does one thing, and calls `Base::send`. That is a wrapper, written with inheritance. Inheritance fixes the combination at compile time and multiplies: 2 channels × retry × quiet hours × logging is 16 classes, and every new behaviour doubles it. The SMS family proves the second cost: the retry and quiet-hours logic already exist twice. Senior Review sees the depth (`deep-inheritance`); the cause is that independent behaviours were stacked as ancestors instead of as objects.

## Wrap, don't subclass
Decorator keeps the interface (`Notifier`) and composes behaviour at run time.
- **Channels** know only how a message leaves: `EmailNotifier`, `SmsNotifier`. They become `final` leaves.
- **Decorators** own a `std::unique_ptr<Notifier>` and add one behaviour around it. A tiny `NotifierDecorator` base holds the pointer and a protected `forward`, so each decorator is a constructor and a `send`.
- **The factory** turns `"email+retry+quiet+log"` into `Logged(QuietHours(Retrying(Email)))`. Combinations nobody wrote a class for now work for free, and the goal tests use one.

## Order is behaviour
Decorators compose like function calls, so `Logged(QuietHours(x))` and `QuietHours(Logged(x))` differ: the second never logs a held message. The legacy class logged everything, so `Logged` must be outermost. The same reasoning places `QuietHours` outside `Retrying` (no point retrying a message you are holding). State the order in the factory, and test it; the `log_inside_quiet` wrong refactor shows how plausible the other order sounds.

## The safe sequence
1. Add `NotifierDecorator` and `Retrying`. Change only `"email+retry"` and `"sms+retry"` in the factory to build `Retrying(channel, 3)`. Run the suite.
2. Add `QuietHours`, generalised to any `[start, end)` window, and switch the `+quiet` recipes. Run the suite.
3. Add `Logged` and switch the last recipe. Run the suite.
4. Delete the six ladder classes (the compiler finds stragglers), mark the channels `final`, and replace the if-chain with the recipe parser.

## Design notes and trade-offs
- **Ownership.** Each decorator owns its inner notifier through `unique_ptr`, so a stack is one owner chain destroyed outside-in, and nobody can share a half-stack by accident. Borrowed things that outlive the stack (`Outbox&`, the log vector) stay references, documented as such.
- **Decorator vs Bridge.** Bridge splits two dimensions that vary independently into two hierarchies joined by a pointer, for example what is sent (receipt, alert, digest formatting) and how (email, SMS). That is the right tool if the next wish is "a digest format for every channel". Here the extra dimension is optional, stackable behaviour around a send, which is what Decorator is for. A real notification service often has both: a Bridge between message templates and channels, with decorators around the channel.
- **Decorator vs a pipeline of policies.** An alternative is one `Notifier` with a `std::vector<std::unique_ptr<SendPolicy>>` run in order. It reads well for "before send" checks but cannot easily express retry (which calls the inner send several times) or logging the final outcome. Decorators handle "around" behaviour naturally.
- **Costs.** Each layer is a virtual call and a heap allocation, irrelevant next to network I/O. Debugging a stack means stepping through wrappers; a `describe()` method that prints the stack helps on-call engineers.
- **Retry honesty.** Real retry wants backoff with jitter, a retry budget and idempotency keys so a "failed" send that actually arrived is not duplicated. Those belong inside `Retrying` and are the natural follow-up in an interview.

## Over-applying it
Decorating something that has one behaviour and no plausible combinations adds indirection for nothing. Deep stacks where decorators depend on each other's internals ("Logged must know whether Retrying tried three times") break the pattern's promise; pass that information through the result type instead. And a decorator that changes the interface (adds methods callers must downcast to reach) is no longer a decorator.

## Interview signal
SDE II: spots the combinatorial explosion and introduces decorators that keep the tests green. Senior: owns inner objects with `unique_ptr`, gets the decorator order right and can explain why it matters, generalises quiet hours instead of copying constants, and contrasts Decorator with Bridge and with a policy pipeline. Staff: discusses retries end to end (idempotency keys, backoff, a dead-letter queue, provider failover as another decorator) and how the recipe format is owned and validated across teams.

## Follow-ups
- Held messages should be sent at 07:00 instead of dropped. Where does the queue live, and who drives it?
- Add provider failover: try provider A, then provider B. Decorator, Composite, or Chain of Responsibility?
- Logging needs to know how many attempts were made. How do you pass that up without coupling `Logged` to `Retrying`?
