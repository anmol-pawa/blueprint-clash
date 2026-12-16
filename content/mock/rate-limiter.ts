import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "rate-limiter",
  questions: [
    {
      id: "rl-check-commit",
      prompt: "Why does `LimitPolicy` have separate `check` and `commit` methods instead of one `tryAcquire`?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "limit_policy.h", pattern: "virtual rl::Decision check\\(long long permits, long long now\\) const = 0;" },
        { file: "limit_policy.h", pattern: "virtual void commit\\(long long permits, long long now\\) = 0;" },
      ],
      options: [
        { grade: "strong", text: "So layers combine: check every policy first, charge only if all agree, and a refusal charges nobody.", detail: "So several policies can be combined without charging anyone for a refused request. Admission asks every policy first, and only if all say yes does it commit to each. With one `tryAcquire` the first policy would already have paid when the second refuses, and undoing that payment is messier than never making it. `check` is `const`, so the compiler enforces that looking changes nothing.", why: "Connects the two-step shape to composition, the refusal-is-free rule from the storm, and const-correctness as the enforcement." },
        { grade: "ok", text: "It separates reading from writing, which is cleaner and follows command-query separation, so each method does one thing.", why: "True (command-query separation), but misses the concrete reason: combining layers without charging on refusal." },
        { grade: "weak", text: "So `check` can be called from tests without side effects.", why: "A benefit, not the reason the design needed it." },
      ],
    },
    {
      id: "rl-bucket-vs-window",
      prompt: "Token bucket or sliding-window log: when would you pick each?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "token_bucket.h", pattern: "class TokenBucket : public LimitPolicy" },
        { file: "sliding_window_log.h", pattern: "std::deque<Grant> grants_;" },
      ],
      options: [
        { grade: "strong", text: "Bucket: two numbers, allows bursts. Log: exact 'N in any window', but memory grows with the limit.", detail: "A token bucket stores two numbers per client and allows bursts up to its capacity while holding the long-run rate, which suits APIs where short bursts are fine. A sliding-window log enforces 'at most N in any window' exactly, with no boundary burst, but stores every grant in the window, so memory grows with the limit. If memory matters and approximate is fine, a sliding-window counter (two fixed windows weighted) sits in between.", why: "Compares burst behaviour, exactness and memory, and knows the common middle option." },
        { grade: "ok", text: "Token bucket is more common, so I'd use it unless asked otherwise.", why: "Popularity is not a reason; the deciding factors are burst tolerance and memory." },
        { grade: "red-flag", text: "A fixed window counter is just as good and simpler.", why: "A fixed window lets a client use the whole limit just before a boundary and again just after it: twice the limit in a moment. That burst is why the storm asked for a sliding window." },
      ],
    },
    {
      id: "rl-merge",
      prompt: "When both the client bucket and the global bucket refuse, what wait do you report, and why?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "admission.h", pattern: "std::max\\(so_far\\.retryAfter, next\\.retryAfter\\)" },
        { file: "admission.h", pattern: "rl::Decision::kNever" },
      ],
      options: [
        { grade: "strong", text: "The longer wait, or never if either can never pay: the request needs every layer to agree.", detail: "The longer of the two, and 'never' if either can never pay. The request needs every layer to say yes, so it can only succeed once the slowest one is ready; reporting the shorter wait makes the client retry early, get refused again and add load. The rule lives in one `merge` function so every combination of layers obeys it.", why: "Derives the max from the all-must-agree semantics, handles the never case, and puts the rule in one place." },
        { grade: "ok", text: "The longer wait, so the client doesn't retry too early.", why: "Right answer; misses the 'never' case and where the rule should live." },
        { grade: "weak", text: "Whichever policy refused first, since that is the real reason the request failed and the client should know it.", why: "This is the documented bad design: the client retries too early and is refused again." },
      ],
    },
    {
      id: "rl-integer-time",
      prompt: "Your token bucket uses whole tokens and integer ticks. Why not a `double` of tokens refilled continuously?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [{ file: "token_bucket.h", pattern: "const long long earned = \\(now - anchor_\\) / limit_\\.refillEvery;" }],
      options: [
        { grade: "strong", text: "Floating-point refill drifts at exact boundaries; integer ticks with an anchor keep partial progress exactly.", detail: "Floating-point refill accumulates rounding error, so after enough calls the bucket can grant a token a tick early or late, and tests at exact boundaries become flaky. With integers I keep the tokens and an anchor tick, compute whole tokens earned since the anchor, and move the anchor by exactly what was earned, so the leftover progress toward the next token is never lost or rounded.", why: "Names the failure (drift at boundaries), and explains how the anchor keeps partial progress exactly." },
        { grade: "ok", text: "Integers are faster than doubles.", why: "Not the reason; the issue is exactness at boundaries, not speed." },
        { grade: "weak", text: "A double would work fine as long as I round to the nearest token when comparing.", why: "Rounding at comparison time does not remove the accumulated drift; it moves where it shows." },
      ],
    },
    {
      id: "rl-distributed",
      prompt: "Now the limit must hold across 20 API servers behind a load balancer. What changes, and what do you give up?",
      dimension: "extensibility",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [{ file: "limiter_impl.h", pattern: "class LimiterImpl : public rl::RateLimiter" }],
      options: [
        { grade: "strong", text: "Move the counter to a shared store with an atomic check-and-charge, and decide fail-open vs fail-closed.", detail: "Per-process state no longer enforces a global limit, so the counter moves to a shared store, for example a Redis key per client updated by an atomic script that does the check and the charge in one step. That adds a network hop per request and a dependency that can fail, so I would decide whether to fail open or closed, and for very hot clients hand each server a local slice of the allowance and refill the slices from the store, trading some accuracy for latency. The `LimitPolicy` interface survives; a remote policy is one more implementation.", why: "Identifies the shared-state problem, atomicity, the latency and availability cost, a fail-open decision and an approximate local-quota option." },
        { grade: "ok", text: "Divide the limit by 20 and keep everything local.", why: "Cheap and sometimes used, but only correct if the load balancer spreads each client evenly; with sticky or skewed routing clients get far less or more than their limit." },
        { grade: "red-flag", text: "Nothing changes; each server enforces the limit and together they enforce it too.", why: "Each server allows the full limit, so a client gets up to 20 times its limit." },
      ],
    },
    {
      id: "rl-memory",
      prompt: "A client policy is created the first time a client is seen and never removed. Is that a problem?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [{ file: "client_policies.h", pattern: "policies_\\.emplace\\(client, factory_\\(\\)\\)" }],
      options: [
        { grade: "strong", text: "Yes, it grows without bound; drop clients idle longer than a full refill, which changes no decision.", detail: "Yes, in a long-running service with many distinct or spoofed client ids the map grows without bound. A full token bucket carries no state worth keeping, so it can be dropped and recreated full; I would expire entries idle longer than the time to refill completely, which changes no decision. I'd prove it with a test that an expired client behaves exactly like a new one.", why: "Sees the unbounded growth, finds the expiry rule that is provably behaviour-preserving, and states how to test it." },
        { grade: "ok", text: "Yes; I'd cap the map with an LRU of a few thousand clients and evict the least recently seen client when it fills.", why: "Bounds memory, but evicting a client whose bucket is not full resets it, which can grant a burst it should not get." },
        { grade: "red-flag", text: "No, the number of clients is small.", why: "Nothing in the API limits client ids; unbounded per-key state is a classic denial-of-service vector." },
      ],
    },
    {
      id: "rl-boundary-tests",
      prompt: "Which tests would you write first for the sliding window, and why those?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [{ file: "sliding_window_log.h", pattern: "return grant\\.at \\+ limit_\\.windowTicks > now;" }],
      options: [
        { grade: "strong", text: "The exact boundary ticks with a fake clock, then refusals not logged and multi-permit waits.", detail: "The exact boundary ticks: a grant at t is still counted at t + window - 1 and gone at t + window, so I test both ticks with a fake clock. Then a burst straddling what would be a fixed-window boundary, a refused request followed by a grant (refusals must not be logged), and a multi-permit request whose wait needs several old grants to leave. Off-by-one and retry-hint bugs only show at those exact ticks.", why: "Writes the interval down, tests both sides of it with an injected clock, and targets the documented failure modes." },
        { grade: "ok", text: "A test that sends twice the limit in one burst and checks that exactly the first half are granted and the rest refused.", why: "Covers the obvious case; every documented wrong design passes it." },
        { grade: "weak", text: "A load test with random timings to see whether anything breaks.", why: "Random timing rarely lands on the exact boundary tick, and without a fake clock it is not reproducible." },
      ],
    },
  ],
};
