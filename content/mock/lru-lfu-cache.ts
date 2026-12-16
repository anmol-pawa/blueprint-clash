import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "lru-lfu-cache",
  questions: [
    {
      id: "lru-o1",
      prompt: "How does your LRU policy make `get` and `put` O(1), and what does each structure hold?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "lru_policy.h", pattern: "std::list<std::string> order_" },
        { file: "lru_policy.h", pattern: "std::unordered_map<std::string, std::list<std::string>::iterator> position_" },
      ],
      options: [
        { grade: "strong", text: "A recency-ordered `std::list` plus a hash map from key to list iterator; a touch is an O(1) splice.", detail: "A doubly linked list ordered by recency, plus a hash map from key to the key's list iterator. A touch splices the node to the front in O(1) because I already hold its iterator, and the victim is the back. `std::list` iterators stay valid when other nodes move, which is what makes storing them safe.", why: "Names both structures, why the iterator map gives O(1), and the iterator-stability guarantee the design relies on." },
        { grade: "ok", text: "A hash map for lookups and a linked list for the order; moving a key to the front of a list is always O(1).", why: "Right shape, but doesn't say how the list node is found in O(1) (the stored iterator) or why storing iterators is safe." },
        { grade: "weak", text: "A `std::map` sorted by last-access time, so the oldest is `begin()`.", why: "Works, but every touch is an erase and an insert at O(log n), and timestamps can collide." },
        { grade: "red-flag", text: "A vector of keys; on access I find the key and move it to the end.", why: "Finding and moving in a vector is O(n) per call, which is the thing the question rules out." },
      ],
    },
    {
      id: "lru-split",
      prompt: "Why are the entries, the eviction order, the stats and the listener four separate classes, rather than one cache class?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "cache_impl.h", pattern: "EntryStore store_;" },
        { file: "cache_impl.h", pattern: "std::unique_ptr<cachex::EvictionPolicy> policy_;" },
        { file: "cache_impl.h", pattern: "StatsCounter stats_;" },
        { file: "cache_impl.h", pattern: "RemovalNotifier notifier_;" },
      ],
      options: [
        { grade: "strong", text: "They change for different reasons; the policy seam is why LFU is a new class and the cache doesn't change.", detail: "They change for different reasons: storage and capacity are fixed, the eviction rule was the first change request, and notification was the second. With the rule behind `EvictionPolicy`, LFU is a new class and the cache does not change. The cache class only sequences the four and owns the one thing none of them can: the order of operations on an eviction.", why: "Explains the split by axes of change, points to the storm it paid for, and names what the coordinator still owns." },
        { grade: "ok", text: "Smaller classes are easier to test and easier to read, so I split it up early.", why: "True, but it is a side effect; the reason that decides the split is which parts change independently." },
        { grade: "weak", text: "It follows the Single Responsibility Principle.", why: "Names the principle without saying what the responsibilities are or what the split bought here." },
      ],
    },
    {
      id: "lru-notify-order",
      prompt: "When an entry is evicted, in what order do you remove it, update the policy and notify the listener, and why does the order matter?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "cache_impl.h", pattern: "store_\\.remove\\(victim\\)[\\s\\S]*policy_->onErase\\(victim\\)[\\s\\S]*notifier_\\.removed\\(victim" },
      ],
      options: [
        { grade: "strong", text: "Remove, update the policy, count, then notify: the listener may call back in and must see a consistent cache.", detail: "Remove from the store, tell the policy, count it, then notify. The listener is foreign code: it may call back into the cache, for example `contains` or `size`, so it must see a consistent state where the entry is already gone. Notifying first would expose a half-updated cache, and a re-entrant call could even choose the same victim again.", why: "Treats the callback as re-entrant foreign code and derives the order from the invariant it must observe." },
        { grade: "ok", text: "Notify after removing, because that is the order the requirement describes for listeners.", why: "Correct order, but no reason; the reason (re-entrancy and consistency) is what the interviewer is fishing for." },
        { grade: "red-flag", text: "It doesn't matter; the listener only logs.", why: "The cache cannot know what the listener does. Assuming callbacks are harmless is how re-entrancy bugs ship." },
      ],
    },
    {
      id: "lru-lfu-next",
      prompt: "Product wants LFU with an LRU tie-break. What do you add, what do you change, and what is the complexity?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "lru_policy.h", pattern: "class LruPolicy : public cachex::EvictionPolicy" },
        { file: "lru_policy.h", pattern: "std::string chooseVictim\\(\\) override" },
      ],
      options: [
        { grade: "strong", text: "A new `LfuPolicy` behind the same hooks: frequency buckets of recency lists plus a minimum-frequency pointer, all O(1).", detail: "A new `LfuPolicy` implementing the same four hooks, and nothing in the cache changes. For O(1): a map from key to its frequency and list position, and a map from frequency to a recency-ordered list of keys, plus the current minimum frequency. A touch moves the key from list f to list f+1 and bumps the minimum if list f emptied; the victim is the back of the minimum list; a new key resets the minimum to 1.", why: "Shows the seam pays off (no change to the cache) and gives the standard O(1) LFU with the minimum-frequency bookkeeping." },
        { grade: "ok", text: "A new policy class that keeps a use counter per key in a hash map, and when it must evict, scans all keys for the smallest count.", why: "Right seam, but eviction is O(n) and the LRU tie-break is not handled." },
        { grade: "weak", text: "Add an `if (mode == LFU)` branch in the cache's eviction code.", why: "Edits the coordinator for a change the policy interface was built to absorb." },
      ],
    },
    {
      id: "lru-concurrency",
      prompt: "This cache sits in front of a hot service and many threads call `get`. Why can't you use a shared (reader) lock for `get`, and what would you do instead?",
      dimension: "design",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [{ file: "cache_impl.h", pattern: "policy_->onAccess\\(key\\)" }],
      options: [
        { grade: "strong", text: "A hit is a write (it reorders the list), so one mutex; under contention, shard by key and accept approximate LRU.", detail: "A `get` hit is a write: it moves the key in the recency list and bumps the stats, so concurrent readers would race on the list. One mutex is correct; at high contention I would shard by key hash into N independent caches, each with its own lock and capacity/N, accepting that eviction becomes approximately LRU across the whole cache. Real caches also buffer recency updates and apply them in batches, trading exactness for throughput.", why: "Spots that reads mutate, proposes the simple correct lock, and the scalable option with its precise cost (approximate global LRU)." },
        { grade: "ok", text: "Use a `std::shared_mutex`: shared lock for `get` since it only reads, exclusive for `put`.", why: "The usual reflex, but wrong here: `get` reorders the list, so two shared holders corrupt it." },
        { grade: "weak", text: "Make the list and map lock-free.", why: "A lock-free LRU list is a research problem; proposing it without a plan reads as hand-waving." },
      ],
    },
    {
      id: "lru-listener-ownership",
      prompt: "The cache keeps the listener as a `shared_ptr`. Why not a raw pointer or a `unique_ptr`?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [{ file: "removal_notifier.h", pattern: "std::shared_ptr<cachex::RemovalListener> listener_" }],
      options: [
        { grade: "strong", text: "The caller keeps using the listener too, so ownership really is shared; `unique_ptr` would take it away.", detail: "The API takes a `shared_ptr` because the caller usually keeps using the listener (it is their metrics or log sink), so ownership is genuinely shared and the cache must keep it alive while it may call it. A `unique_ptr` would take it away from the caller; a raw pointer would leave the lifetime to a comment. The cost is that a listener holding a `shared_ptr` back to the cache makes a cycle, which a `weak_ptr` on that side breaks.", why: "Justifies shared ownership from how the object is used, contrasts both alternatives and names the cycle risk." },
        { grade: "ok", text: "`shared_ptr` is safer than raw pointers, and it frees the listener automatically.", why: "True in general but not an argument for shared over unique ownership here." },
        { grade: "red-flag", text: "Because `unique_ptr` can't be stored in a class.", why: "It can; `unique_ptr` members are the default for owned parts (the policy here is one)." },
      ],
    },
    {
      id: "lru-policy-tests",
      prompt: "How would you test an eviction policy on its own, without the cache around it?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [{ file: "lru_policy.h", pattern: "void onAccess\\(const std::string& key\\) override" }],
      options: [
        { grade: "strong", text: "Script the hooks directly and assert `chooseVictim`; then check the cache fires hooks right with a fake policy.", detail: "Drive the four hooks directly in a scripted order and assert `chooseVictim`: insert a, b, c, access a, so the victim is b; erase b, so the victim is c; erase a key the policy never saw, which must be harmless. Then one test through the cache with a recording fake policy, checking that a miss, a `contains` and an erase of an absent key call no hook at all, because the policy contract is about which hooks fire.", why: "Tests the policy through its interface with exact sequences, and separately tests the cache's side of the contract with a fake." },
        { grade: "ok", text: "Fill the cache past capacity and check which key disappears after each insert.", why: "A useful end-to-end check, but it cannot tell whether the cache called the wrong hook or the policy chose wrongly." },
        { grade: "weak", text: "Check that `chooseVictim` returns some key that is in the cache.", why: "Any policy passes, including a broken one." },
      ],
    },
  ],
};
