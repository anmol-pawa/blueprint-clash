import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "notifier-explosion",
  title: "Notification inheritance explosion: wrap, don't subclass",
  goal: "Flatten the `Retrying…`/`QuietHours…`/`Logged…` subclass ladders into two channel classes (`EmailNotifier`, `SmsNotifier`) and three decorators (`Retrying`, `QuietHours`, `Logged`) that each own a `std::unique_ptr<Notifier>` and add one behaviour around it. `makeNotifier` builds a stack from the recipe, so any combination works without a new class. Keep every existing test green.",
  concepts: ["Decorator", "composition over inheritance", "class explosion", "decorator order", "ownership with unique_ptr", "Bridge vs Decorator"],
  targets: ["deep-inheritance"],
  hints: [
    "Count the classes you would need for every combination of 2 channels and 3 optional behaviours: 2 × 2 × 2 × 2 = 16, and the copy for SMS already exists. Each subclass level adds exactly one behaviour around `Base::send`. That is a wrapper hiding inside an inheritance chain.",
    "Keep `EmailNotifier` and `SmsNotifier` as the only channels. Write a `NotifierDecorator` base that owns a `std::unique_ptr<Notifier>` and forwards to it, then three `final` decorators: `Retrying(inner, maxAttempts)`, `QuietHours(inner, startHour, endHour)` and `Logged(inner, log, label)`, each doing its one job before or after `forward(m)`.",
    "Order is behaviour: the old logged class logs held messages too, so `Logged` must be outermost and `QuietHours` must wrap `Retrying`. Have `makeNotifier` split the recipe on `+`, build the channel from the first part, and wrap the stack once per later part in the order written; return `nullptr` for an unknown channel or layer. A quiet window may wrap midnight (22 to 7) or not (12 to 14).",
  ],
  wrong: [
    { dir: "log_inside_quiet", fails: "behaviour", failingTests: ["Log.RecordsEveryOutcome"], reason: "Moves `Logged` next to the channel \"so it sees the real delivery result\". Decorators compose like function calls, so the order is behaviour: with quiet hours outside the log, a message held at night never reaches `Logged`, and support loses the record of it." },
    { dir: "attempts_off_by_one", fails: "behaviour", failingTests: ["Retry.GivesUpAfterThreeAttempts"], reason: "Reads `maxAttempts` as the number of retries and sends once before the loop, so three becomes four. The legacy loop said attempts; a rewrite that changes a counter's meaning needs a test at the boundary, and the suite has one." },
    { dir: "hardcoded_hours", fails: "goal", failingTests: ["Goal.QuietHoursAreConfigurable"], reason: "Builds the decorators but copies the legacy `22`/`7` into `QuietHours` and ignores its constructor arguments. Every old recipe uses those hours, so the suite stays green; the first team that wants a different window (or one that does not wrap midnight) gets the wrong one silently." },
  ],
};
