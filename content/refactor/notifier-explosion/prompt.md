# Notification inheritance explosion

It began with `EmailNotifier`. Then deliveries failed, so `RetryingEmailNotifier` was born; then customers complained about 3 a.m. texts, so `QuietHoursRetryingEmailNotifier`; then support wanted a record, so `LoggedQuietHoursRetryingEmailNotifier`. SMS got the same ladder by copy and paste. Product now wants quiet hours without retry for push, and logging for SMS. Each wish is another subclass, and Senior Review already flags the four-level chain.

**Your goal:** wrap, don't subclass (Decorator). The hidden goal tests stack decorators around a channel the legacy code never saw:

```cpp
class Retrying final : public Notifier {    // (via a small NotifierDecorator base, if you like)
 public:
  Retrying(std::unique_ptr<Notifier> inner, int maxAttempts);       // attempts in total
};
class QuietHours final : public Notifier {
 public:
  QuietHours(std::unique_ptr<Notifier> inner, int startHour, int endHour);  // [start, end), may wrap midnight
};
class Logged final : public Notifier {
 public:
  Logged(std::unique_ptr<Notifier> inner, std::vector<std::string>& log, std::string label);
};
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green: message formats, 3 attempts in total, quiet hours 22:00-07:00 unless urgent, one log line per send (held messages included), `nullptr` for unknown recipes.
- Keep the file name `notify.h`, `Message`, `Outbox`, `Notifier`, `EmailNotifier`, `SmsNotifier` and `makeNotifier(recipe, outbox, log)`.
- Hidden goal tests wrap a test-only push channel in each decorator, build a combination no legacy class covers, and use quiet windows other than 22-7.
- You are scored on the suite staying green, the goal tests, the `deep-inheritance` finding removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
