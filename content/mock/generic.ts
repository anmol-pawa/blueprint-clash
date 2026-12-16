import type { ReviewQuestion } from "@/lib/mock/types";

/**
 * Probes an interviewer reaches for after reading the candidate's code. Each is triggered by something in the run
 * (a Senior Review finding, a storm that broke tests, low OCP, failing base tests) or is an `always` question used
 * only to fill the conversation when a workshop bank runs short.
 */
export const genericQuestions: ReviewQuestion[] = [
  {
    id: "g-ownership",
    prompt: "I see `new` in your code without anything owning the result. Walk me through who deletes that object, and what happens if the function throws halfway.",
    dimension: "codeQuality",
    level: "SDE2",
    trigger: { kind: "finding", rules: ["raw-new"] },
    options: [
      { grade: "strong", text: "Nobody owns it, which is the bug: it should be a `unique_ptr` from `make_unique`, freed on every path, exceptions included.", detail: "Nobody owns it explicitly, which is the bug. I would return or store a `std::unique_ptr` from `std::make_unique`, so the owner is in the type, the destructor frees it on every path including exceptions, and transferring it needs a visible `std::move`.", why: "Names the ownership model, the exception path and the fix that makes ownership part of the type." },
      { grade: "ok", text: "I'd switch to `std::shared_ptr` everywhere so I never have to think about deletion.", why: "Fixes the leak but hides the ownership question and adds reference counting and possible cycles. Shared ownership should be a decision, not a default." },
      { grade: "weak", text: "The container's destructor deletes everything it holds, so it's fine as long as nothing throws between the `new` and the insert.", why: "Admits the exception path leaks and relies on every future edit keeping the manual delete in step." },
      { grade: "red-flag", text: "The process exits at the end anyway, so the OS reclaims the memory.", why: "Long-running services never exit; this tells the interviewer the candidate does not think about resource lifetimes." },
    ],
  },
  {
    id: "g-virtual-dtor",
    prompt: "Your interface has virtual methods but no virtual destructor. Does that matter if every object is held by a `unique_ptr` to the base?",
    dimension: "codeQuality",
    level: "SDE2",
    trigger: { kind: "finding", rules: ["virtual-destructor", "object-slicing"] },
    options: [
      { grade: "strong", text: "Yes: deleting a derived object through a `Base*` without a virtual destructor is undefined behaviour.", detail: "Yes. `unique_ptr<Base>` calls `delete` through a `Base*`, and deleting a derived object through a base pointer without a virtual destructor is undefined behaviour: the derived destructor and its members' destructors may never run. `virtual ~Base() = default;` fixes it.", why: "Correct about the mechanism (delete through the base) and the consequence (undefined behaviour), with the idiomatic fix." },
      { grade: "ok", text: "It matters only when the derived class has members of its own to clean up; an empty derived class is harmless.", why: "Describes the usual symptom, but the standard makes it undefined behaviour regardless, so 'only when' is a trap." },
      { grade: "red-flag", text: "No, `unique_ptr` knows the real type, so it calls the right destructor.", why: "`unique_ptr<Base>` uses `default_delete<Base>`; it does not remember the dynamic type. (`shared_ptr` created from a `Derived*` does capture the deleter, which is a common source of this confusion.)" },
    ],
  },
  {
    id: "g-god-class",
    prompt: "This one class does most of the work. If I asked you to split it, where would the seams be?",
    dimension: "design",
    level: "SDE2",
    trigger: { kind: "finding", rules: ["god-class", "long-function"] },
    options: [
      { grade: "strong", text: "Split by reason to change: stored state, the varying rule, the output; keep a thin coordinator.", detail: "By reason to change: the state it stores, the rule that varies (pricing, eviction, matching) behind an interface, and the part that announces or formats results. The class that is left becomes a thin coordinator that calls them in order and owns the invariant between them.", why: "Splits by responsibility and change axis, and keeps one owner for the cross-cutting invariant." },
      { grade: "ok", text: "I'd move the private helper functions into a separate utility class so the main file gets shorter.", why: "Makes the file shorter without separating responsibilities; the helpers still change for every reason the class did." },
      { grade: "weak", text: "One class per public method, so each one is small.", why: "Over-splits by syntax rather than by responsibility and scatters the shared state." },
      { grade: "red-flag", text: "It's fine as is: one class is easier to read than many.", why: "In a machine-coding round the split is most of what is being scored; defending the god class without trade-offs reads as not knowing SRP." },
    ],
  },
  {
    id: "g-type-switch",
    prompt: "You switch on a type tag to decide behaviour. When is that the right call, and when would you replace it with polymorphism?",
    dimension: "extensibility",
    level: "Senior",
    trigger: { kind: "finding", rules: ["type-tag-switch", "dynamic-cast-chain"] },
    options: [
      { grade: "strong", text: "Depends on what grows: new kinds favour virtual methods; new operations favour a switch or `std::variant`.", detail: "It depends on which axis grows. If new kinds keep arriving, each one means editing every switch, so a virtual method per kind (or a Strategy) keeps additions local. If the kinds are closed and new operations keep arriving, a switch or `std::variant` with `std::visit` is simpler and the compiler can check exhaustiveness. Here the storms added kinds, so I'd move to polymorphism.", why: "States the expression problem, both sides, and decides from the evidence in this problem." },
      { grade: "ok", text: "Polymorphism is always better than a switch, because a virtual call follows Open/Closed and a switch never does.", why: "Right for this case, but 'always' ignores closed sets where a switch or variant is clearer." },
      { grade: "weak", text: "I'd add a `default:` case so new types don't crash.", why: "Hides missing behaviour instead of making it impossible to forget." },
    ],
  },
  {
    id: "g-public-fields",
    prompt: "These domain objects expose their fields publicly. What could go wrong?",
    dimension: "design",
    level: "SDE2",
    trigger: { kind: "finding", rules: ["public-mutable-field", "singleton-instance"] },
    options: [
      { grade: "strong", text: "Any code can break the object's invariants unnoticed; change state only through methods that keep them.", detail: "Any code can put the object into a state that breaks its invariants, for example a balance that no longer matches its transactions, and I can't find who did it. I'd make the fields private, change state only through methods that keep the invariant, and keep plain structs for passive data with no invariant.", why: "Ties encapsulation to invariants and keeps the honest exception for invariant-free data." },
      { grade: "ok", text: "I'd add a getter and a setter for every field, so all access goes through methods and the fields can be private.", why: "A setter per field keeps the same hole with more code; the point is methods that preserve invariants." },
      { grade: "red-flag", text: "Nothing, the tests pass.", why: "Tests check today's callers; encapsulation protects against tomorrow's." },
    ],
  },
  {
    id: "g-storm-failed",
    prompt: "The second requirement broke some of your tests. Looking back, what in the original design made that change hard?",
    dimension: "extensibility",
    level: "Senior",
    trigger: { kind: "storm-failed" },
    options: [
      { grade: "strong", text: "The rule that changed was inline where it was used, so the change had to edit working code.", detail: "The rule that changed was written inline where it was used, so the change had to edit working code and I missed a case. A clarifying question about how that rule varies would have told me to put it behind its own interface from the start; then the change is a new class and the old tests do not move.", why: "Locates the missing seam, links it to clarification, and describes what the fix buys." },
      { grade: "ok", text: "I ran out of time near the end; with ten more minutes I'd have found and fixed the failing tests.", why: "Honest but shallow: it explains the outcome, not the design cause." },
      { grade: "red-flag", text: "The requirement was unfair; it wasn't in the original brief.", why: "Changing requirements are the point of the round. Blaming them is a strong negative signal." },
    ],
  },
  {
    id: "g-low-ocp",
    prompt: "To absorb the change requests you edited a lot of existing code. What would let the next change be an addition instead?",
    dimension: "extensibility",
    level: "Senior",
    trigger: { kind: "low-ocp" },
    options: [
      { grade: "strong", text: "Give the axis that changed in both storms an interface, and stop there: no seams nobody asked for.", detail: "Find the axis that varied in both changes and give it an interface the core calls, with the variants as separate classes chosen at construction. I would stop there: adding seams for axes nobody asked about costs readability, so I add one when a second variant appears or the interviewer hints it will.", why: "Introduces the seam where change actually happened and states the YAGNI counterweight." },
      { grade: "ok", text: "Put an interface in front of every class from the start, so any part can be swapped when a change comes.", why: "Creates seams everywhere, including where nothing varies: harder to read, no more extensible where it matters." },
      { grade: "weak", text: "Use more `if` checks with feature flags so old behaviour stays the same.", why: "Keeps old tests green by growing conditionals, which is the opposite of closing the code to modification." },
    ],
  },
  {
    id: "g-base-failed",
    prompt: "Some of the hidden tests fail. How did you check your code before submitting?",
    dimension: "testing",
    level: "SDE2",
    trigger: { kind: "base-failed" },
    options: [
      { grade: "strong", text: "I should have listed the spec's edge cases first and checked each one with a tiny driver.", detail: "I ran the given cases, but I should have listed edge cases from the requirements first: empty input, the exact boundary, a repeated id, an operation on something that does not exist, and the order of results on ties. Then a tiny driver that checks each one, written before the second feature.", why: "Shows a repeatable way to find edge cases from the spec, and when to do it." },
      { grade: "ok", text: "I tested the main flow manually by printing results.", why: "Normal under time pressure, but it only covers the happy path." },
      { grade: "red-flag", text: "The hidden tests probably check behaviour that wasn't in the brief; my code does what the brief literally said.", why: "The failing behaviours were in the brief or a clarifying answer; this deflects instead of debugging." },
    ],
  },
  {
    id: "g-thread-safety",
    prompt: "Suppose several threads call your public API at once. What is the simplest correct change, and what would you measure before doing more?",
    dimension: "design",
    level: "Senior",
    trigger: { kind: "always" },
    options: [
      { grade: "strong", text: "Name the invariant, then hold one mutex over every check-then-act on it; split locks only if profiling says so.", detail: "Name the invariant first, then guard everything that touches it with one mutex in the class that owns that state, held for the whole check-then-act so no other thread sees a half-done update. Only if profiling shows contention would I split locks, with a fixed lock order, or shard the state.", why: "Starts from the invariant and atomic check-then-act, keeps it simple, and names the next step with its cost." },
      { grade: "ok", text: "Make every field `std::atomic`.", why: "Individual atomics don't make a multi-field update atomic; check-then-act across fields still races." },
      { grade: "weak", text: "Give each public method its own mutex and lock it for the whole method body.", why: "Different mutexes per method do not exclude each other, so two methods can still interleave on the same state." },
      { grade: "red-flag", text: "C++ containers are thread-safe, so nothing is needed.", why: "Standard containers allow concurrent reads only; any concurrent write is a data race." },
    ],
  },
  {
    id: "g-testing-strategy",
    prompt: "If you had 15 more minutes, which tests would you write first?",
    dimension: "testing",
    level: "SDE2",
    trigger: { kind: "always" },
    options: [
      { grade: "strong", text: "Boundary tests for the rule that varies, one test per error path, then one realistic end-to-end scenario.", detail: "Unit tests for the rule that varies, through its interface, with the boundary values from the requirements; then one test per error path of the public API; then a test that the parts work together on one realistic scenario. Each test checks one behaviour, so a failure says what broke.", why: "Prioritises by risk, aims at boundaries and error paths, and keeps tests diagnostic." },
      { grade: "ok", text: "One big end-to-end test that drives the whole system through a realistic session and compares the final output.", why: "Useful as a smoke test, but a failure doesn't say what broke and boundaries go untested." },
      { grade: "weak", text: "Tests for the getters, since they are easy to write.", why: "Covers the least risky code first." },
    ],
  },
  {
    id: "g-over-engineering",
    prompt: "Some interviewers worry about over-engineering in 90 minutes. Is there anything in your design you would remove?",
    dimension: "communication",
    level: "Senior",
    trigger: { kind: "always" },
    options: [
      { grade: "strong", text: "Any interface with one implementation and no reason to vary; each abstraction must earn its hop.", detail: "Any interface with one implementation and no stated reason to vary is a candidate. I would keep the ones the requirements or the change requests justify and say out loud why each exists; the cost of an extra abstraction is a reader following one more hop.", why: "Admits the trade-off, gives a test for keeping an abstraction, and names its cost." },
      { grade: "ok", text: "No, more patterns make it more extensible.", why: "Treats patterns as points rather than tools with costs." },
      { grade: "weak", text: "I'd remove the interfaces and put everything in one class to be safe.", why: "Swings to the other extreme without weighing what the interfaces bought." },
    ],
  },
  {
    id: "g-errors",
    prompt: "How does your API report errors, and why that way rather than exceptions?",
    dimension: "codeQuality",
    level: "Senior",
    trigger: { kind: "always" },
    options: [
      { grade: "strong", text: "Expected outcomes are values in the signature (`optional`, a result enum); exceptions are for broken preconditions.", detail: "Expected outcomes the caller must handle, like 'not found' or 'refused', are values: `std::optional`, an enum result or a small result struct, so they show up in the signature. Exceptions are for broken preconditions or resource failures the immediate caller can't fix. Mixing the two for the same outcome is the thing to avoid.", why: "Separates expected outcomes from exceptional ones and ties the choice to the API contract." },
      { grade: "ok", text: "Exceptions everywhere, because return codes get ignored.", why: "A fair concern, but using exceptions for routine outcomes makes the control flow hidden and costly." },
      { grade: "red-flag", text: "I return -1 or an empty string when something goes wrong, and document it in a comment.", why: "Sentinel values collide with real values and are easy to ignore; this is what `optional` and result types exist to fix." },
    ],
  },
];
