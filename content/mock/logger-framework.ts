import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "logger-framework",
  questions: [
    {
      id: "lg-order",
      prompt: "In a collapsing sink the level filter comes before the repeat collapser. What would change if you swapped them?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "logger_impl.h", pattern: "if \\(collapse\\) chain = std::make_unique<RepeatCollapser>\\(std::move\\(chain\\)\\);\\s*chains_\\.push_back\\(std::make_unique<MinLevelFilter>\\(minimum, std::move\\(chain\\)\\)\\);" },
        { file: "handlers.h", pattern: "only lines that reach the sink can start or break a run" },
      ],
      options: [
        { grade: "strong", text: "Lines the sink never shows could break a run: Error, hidden Debug, same Error would print the error twice.", detail: "The collapser would see lines that the sink filters out. On an Error-only sink, the sequence Error X, Debug Y, Error X looks like two identical neighbours to the reader, but the hidden Debug line would end the run and X would be printed twice. With the filter first, a run is defined by what the sink really shows. In a chain of decorators the order is part of the behaviour, so I build it in one place and test it.", why: "Gives a concrete sequence where the output differs, and concludes that the order is behaviour." },
        { grade: "ok", text: "The output would be the same, but the collapser would do extra work on lines that are about to be dropped anyway.", why: "The extra work is real, but the output does change, which is the more serious effect." },
        { grade: "weak", text: "Nothing changes, because with the decorator pattern the wrappers are independent and can be stacked in any order you like.", why: "Decorators share an interface, not a freedom of order; stateful ones rarely commute." },
      ],
    },
    {
      id: "lg-sink-owner",
      prompt: "`addSink` takes a `unique_ptr<Sink>`. What does that tell the caller, and how can a test still read what the sink received?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "logger_impl.h", pattern: "bool addSink\\(std::unique_ptr<logx::Sink> sink, logx::Level minimum\\) override" },
        { file: "handlers.h", pattern: "std::unique_ptr<logx::Sink> sink_;" },
      ],
      options: [
        { grade: "strong", text: "The logger owns the sink from then on. A test sink writes into a shared record that the test also holds.", detail: "The signature says that ownership moves: the caller must `std::move` the sink in, the logger decides when it dies, and nobody else can close the file under it. For a test, the sink is a thin writer around a `shared_ptr` to a vector of lines; the test keeps the other `shared_ptr` and reads the vector. What needs sharing is the recorded data, not the sink itself, so the production signature does not have to be weakened for the tests.", why: "Reads ownership from the signature and separates sharing the recorded data from sharing the sink." },
        { grade: "ok", text: "It transfers ownership. In a test I would keep the raw pointer from `get()` before moving it in, and read through that pointer.", why: "It works while the logger is alive, but the pointer dangles as soon as the logger is destroyed, which is when flush tests like to look." },
        { grade: "weak", text: "It says very little; I would change it to a `shared_ptr`, so that the tests and the application can both keep the sink.", why: "Makes ownership vague in production only to help a test that has a better option." },
        { grade: "red-flag", text: "A `unique_ptr` is faster than a `shared_ptr`, and in the test I'd add a public getter for the sinks.", why: "Misses that this is about ownership, and opens up the logger's internals for a test." },
      ],
    },
    {
      id: "lg-category",
      prompt: "`db` is set to Warn and `db.pool` to Debug. What happens to an Info line from `db.pool.conn`, and to one from `dbx`?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "level_policy.h", pattern: "const std::size_t dot = path\\.rfind\\('\\.'\\);" },
        { file: "level_policy.h", pattern: "return global_;" },
      ],
      options: [
        { grade: "strong", text: "`db.pool.conn` logs, since `db.pool` is its nearest setting. `dbx` is a separate name and uses the global level.", detail: "The lookup walks up the dotted path: `db.pool.conn` has no setting, `db.pool` has Debug, and it stops there, so the Info line is logged and the Warn on `db` is never consulted. `dbx` is not under `db`: the walk cuts at dots, not at characters, so it falls back to the global level. Because it always takes the nearest setting, two settings can never conflict, and the cost is one map lookup per path segment.", why: "Gets both cases right, including the prefix trap, and explains why there is never a conflict." },
        { grade: "ok", text: "`db.pool.conn` logs because `db.pool` is more specific; `dbx` starts with `db`, so it takes Warn and the line is dropped.", why: "The first half is right. The second treats categories as string prefixes, which is the classic bug here." },
        { grade: "weak", text: "Both lines are dropped, because the strictest level anywhere on the path should win when several of them apply.", why: "Then you could never turn up one noisy subsystem for debugging, which is what the feature is for." },
        { grade: "weak", text: "It depends on which of the two levels was set last, since the later call overrides the earlier one.", why: "Behaviour that depends on call order is hard to reason about, and the design avoids it." },
      ],
    },
    {
      id: "lg-rate-cap",
      prompt: "Ops wants the alerting sink to receive at most 10 lines a minute, and to be told how many were dropped. Where does that go?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "handlers.h", pattern: "class Handler \\{" },
        { file: "handlers.h", pattern: "virtual void flush\\(\\) = 0;" },
        { file: "logger_impl.h", pattern: "bool attach\\(std::unique_ptr<logx::Sink> sink, logx::Level minimum, bool collapse\\)" },
      ],
      options: [
        { grade: "strong", text: "A new `Handler` link after the collapser, with an injected clock. But `attach` takes a `bool`; I'd replace that first.", detail: "It is a new link, `RateCap`, holding a count, the window start and an injected clock; when a window with drops ends, or on `flush`, it writes the summary. It goes after the collapser, so ten repeats use two slots (the line and its summary), not ten. The policy, the formatter and the other links do not change. The weak spot is the assembly: `attach` has a `collapse` flag, and a second flag would double the combinations, so I would pass sink options or let the caller build the chain.", why: "Right seam, right position in the chain with a reason, a testable clock, and it admits where the design would creak." },
        { grade: "ok", text: "A new `Handler` that counts lines per minute and forwards only the first ten. Nothing else in the logger needs to change.", why: "Right seam, but it forgets the report of dropped lines, and something must still put the link into the chain." },
        { grade: "weak", text: "In `LoggerImpl::log`, with a counter next to the level check, so that the limit is applied once for the whole logger.", why: "The limit was asked for on one sink; this would silence the file and the console as well." },
        { grade: "weak", text: "The alerting sink can count for itself inside its own `write`, since it is the only one that needs it.", why: "Possible, but the next sink copies the code, and `write` gets no `flush` to report the last drops." },
      ],
    },
    {
      id: "lg-threads",
      prompt: "Twenty threads now log through this object, and one sink is a slow network channel. What do you do?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "logger_impl.h", pattern: "for \\(const auto& chain : chains_\\) chain->handle\\(level, line\\);" },
        { file: "handlers.h", pattern: "void handle\\(logx::Level, const std::string& line\\) override \\{ sink_->write\\(line\\); \\}" },
      ],
      options: [
        { grade: "strong", text: "A mutex first, for correctness. Then a bounded queue and a writer thread for the slow sink, with a rule for when it's full.", detail: "The collapser and the policy hold mutable state, so I start with one mutex around the public calls: correct, and lines have one order everywhere. But then all twenty threads wait for the network. So the slow sink gets a bounded queue and its own writer thread. The decision is what to do when the queue is full: blocking brings the stall back, dropping loses lines, so I would drop the lower levels first and report the count. Shutdown must drain the queue, and a crash can lose what is still in it.", why: "Correctness before speed, isolates the slow sink, and faces the full-queue and shutdown questions." },
        { grade: "ok", text: "I put a mutex around `log`. It is simple and correct, and every sink then sees the lines in the same order as the others.", why: "Correct, but all callers now wait for the slow channel, which was half of the question." },
        { grade: "weak", text: "I give every line its own thread with `std::async`, so that the caller never has to wait for any of the sinks to finish.", why: "No order, no limit on threads, and the collapser is still being changed by several of them at once." },
        { grade: "red-flag", text: "Nothing: each thread builds its own string, and writing a line to a sink is already atomic.", why: "The sinks and the collapser are shared, and no guarantee makes `write` atomic." },
      ],
    },
    {
      id: "lg-collapser-tests",
      prompt: "Which cases would you write for the repeat collapser, and why those?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "handlers.h", pattern: "if \\(running_ && line == last_\\)" },
        { file: "handlers.h", pattern: "if \\(held_ > 0\\) next_->handle\\(lastLevel_" },
      ],
      options: [
        { grade: "strong", text: "No repeat gives no summary, A A A B reports before B, A B A isn't a run, and flush reports once and then resets.", detail: "I drive it with a recording handler as `next` and assert the exact lines. One line alone must give no summary. A A A B must give A, the summary for 2, then B, in that order. A B A has no neighbours, so it stays as it is. After A A, `flush` writes the summary once and a second `flush` writes nothing; after a flush, A is written again rather than counted. Each case catches a different slip: a zero summary, a late one, a run across a gap, and a history that is never reset.", why: "Each case targets a specific mistake, and it checks the exact order of the lines rather than a count." },
        { grade: "ok", text: "Send the same line five times, then a different one, and check that the summary says the message was repeated 4 times.", why: "The main path, with the off-by-one covered, but nothing on flush, single lines or alternating ones." },
        { grade: "weak", text: "Send a thousand random lines and check that the sink gets fewer lines than were sent, which shows that collapsing works.", why: "Random lines rarely repeat, and a sink that loses lines would pass as well." },
        { grade: "weak", text: "Run the application, look through the log file and confirm that the repeats have been collapsed.", why: "A manual look cannot be repeated and will not cover the edges." },
      ],
    },
    {
      id: "lg-hidden-cost",
      prompt: "A team says: \"Debug is off in production, yet logging takes 8% of our CPU.\" Your level check comes first in `log`. How do you respond?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "logger_impl.h", pattern: "void log\\(logx::Level level, const std::string& category, const std::string& message\\) override \\{\\s*if \\(!policy_\\.allows\\(level, category\\)\\) return;" },
      ],
      options: [
        { grade: "strong", text: "Likely real: the message is built before `log` can refuse it. I'd profile with them, then offer a lazy message.", detail: "Their number is plausible and our API may be the reason: `log` takes a finished string, so the caller pays for the concatenation even when the first line of `log` drops it. I would look at a profile together before changing anything, because it could also be the category lookup or the lines that are enabled. If it is the message building, I would add an overload that takes a callable and runs it only when the level passes, move the hottest call sites first, and publish a before-and-after figure so that other teams can decide whether to follow.", why: "Takes the report seriously, sees that the API itself hides the cost, measures first and plans the rollout." },
        { grade: "ok", text: "They should wrap the expensive calls in an `if` on the current level, so that no string is built when Debug is off.", why: "It finds the cause and works, but pushes the fix onto every call site and ignores the category levels." },
        { grade: "weak", text: "I would move the logger to a background thread, so the cost no longer shows up on the threads that serve requests.", why: "The strings are still built on the calling thread, and the total CPU goes up." },
        { grade: "red-flag", text: "That can't be the logger: the level check returns at once, so they should look at their own code.", why: "It is defensive and wrong; the cost is paid while preparing the call, which our signature forces on them." },
      ],
    },
  ],
};
