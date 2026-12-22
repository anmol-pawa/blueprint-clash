import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "ticket-booking",
  questions: [
    {
      id: "tb-derived",
      prompt: "When a hold runs out, nothing in your code runs. How does the seat become available again, and why did you do it that way?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "hold_window.h", pattern: "bool isLive\\(long long expiresAt\\) const \\{ return clock_->now\\(\\) < expiresAt; \\}" },
        { file: "inventory.h", pattern: "return isHeld\\(slot\\) \\? tix::SeatState::Held : tix::SeatState::Available;" },
      ],
      options: [
        { grade: "strong", text: "Held is computed, not stored: a seat counts as held only while its hold's expiry is still ahead of the clock.", detail: "A seat remembers the id of the last hold that covered it, and the hold remembers its expiry. Whether the seat is held is worked out on each question by comparing the clock with that expiry. So the answer is right at every instant, there is no timer thread to race with a confirm, and a fake clock makes it testable. The price is that old hold records stay in memory until something purges them.", why: "Explains the derived state, what it avoids (a timer and its race) and the one cost it leaves behind." },
        { grade: "ok", text: "Each time somebody asks for a seat, I first go through all the holds and release the ones that have expired.", why: "Correct if no entry point forgets the sweep, but it does O(holds) work and turns reads into writes." },
        { grade: "weak", text: "A background thread wakes up every second and frees the seats whose hold has passed its time limit.", why: "The seat is wrong for up to a second, and the thread now races with confirm." },
        { grade: "red-flag", text: "The website tells the server when the customer's countdown reaches zero, and then the seat is released.", why: "A closed browser tab never sends that message, so the seat is blocked for good." },
      ],
    },
    {
      id: "tb-late-confirm",
      prompt: "Ann's hold on A5 expires. Bob holds A5. Then Ann's payment arrives and she confirms. Walk me through what happens.",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "inventory.h", pattern: "if \\(hold\\.user != user\\) return tix::Status::WrongUser;\\s*if \\(!window_\\.isLive\\(hold\\.expiresAt\\)\\) return tix::Status::HoldExpired;[\\s\\S]*slot\\.booked = true;" },
      ],
      options: [
        { grade: "strong", text: "Her hold is found, is hers, but isn't live, so she gets `HoldExpired` before any seat is touched. Bob keeps A5.", detail: "Confirm looks up Ann's own hold id, checks that it is unspent, that it is hers and that it is live, in that order, and all of that before writing to any seat. Hers has expired, so she gets `HoldExpired` and A5 still carries Bob's hold id. The general rule is that a stale lease must be refused at the point of use, the same idea as a fencing token. Her payment then needs a refund path outside this class.", why: "Steps through the checks in order, shows that no write happens, and connects it to stale leases in general." },
        { grade: "ok", text: "She gets an error because the seat is now Bob's; confirm looks at who holds each seat before it books it.", why: "The outcome is right, but the design checks the hold, not the seats. If Bob had not come, a seat check alone would let her through late." },
        { grade: "weak", text: "She paid first, so she should get the seat, and Bob's confirm will fail when he tries to pay a little later.", why: "It breaks the promise made to Bob, whose hold is live, and there is no telling how late a payment may be." },
        { grade: "red-flag", text: "That can't happen, since the payment page closes when the hold expires.", why: "Networks delay messages. Interviewers ask this question precisely because it does happen." },
      ],
    },
    {
      id: "tb-boundary",
      prompt: "How do you test hold expiry, and which ticks matter?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "hold_window.h", pattern: "std::shared_ptr<tix::Clock> clock_;" },
        { file: "hold_window.h", pattern: "long long expiryFromNow\\(\\) const \\{ return clock_->now\\(\\) \\+ ticks_; \\}" },
      ],
      options: [
        { grade: "strong", text: "With a fake clock: at the last live tick confirm works; at the expiry tick it's refused and the seat is free.", detail: "I inject a fake clock and check both sides of the boundary. For a hold placed at 0 that lasts 10 ticks: at 9 the seat is held and confirm succeeds; at 10 confirm says `HoldExpired`, the seat is available and somebody else can hold it, all on the same tick. The important part is that every question agrees at that tick, because a design with two copies of the comparison can use `<` in one and `<=` in the other.", why: "Pins both sides of the boundary, and checks that confirm, seat state and a new hold agree on it." },
        { grade: "ok", text: "With a fake clock: place a hold, jump far past the expiry, and check that the seat is available again and confirm fails.", why: "The right tool, but it misses the boundary tick, where off-by-one bugs live." },
        { grade: "weak", text: "Create the service with a very short hold, sleep slightly longer than that in the test, then check the seat.", why: "Slow and flaky, and it cannot hit the boundary on purpose." },
        { grade: "weak", text: "Expiry is a single comparison, so I'd cover it by reading the code in review instead.", why: "A single comparison is exactly where `<` and `<=` get swapped." },
      ],
    },
    {
      id: "tb-no-limit",
      prompt: "The first version has no per-user limit, yet there is a `NoLimit` class. Why not an `if`, or a maximum of 0 that means unlimited?",
      dimension: "extensibility",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "usage_policy.h", pattern: "class NoLimit : public UsagePolicy" },
        { file: "service.cpp", pattern: "std::make_unique<NoLimit>\\(\\)" },
      ],
      options: [
        { grade: "strong", text: "The booking code always asks the policy, so there's one path and no magic value. It's worth it because two hold paths ask.", detail: "`NoLimit` is a Null Object: both `hold` and `holdBest` ask the policy in the same way, and neither knows whether a limit exists. A maximum of 0 meaning unlimited is a sentinel that every reader has to remember, and it reads like 'nobody may book'. It is a judgement call: before the limit was asked for, I would have had no policy at all. Once there are two rules and two callers, the interface costs less than the repeated condition.", why: "Names the benefit, the danger of the sentinel, and when the abstraction would be too early." },
        { grade: "ok", text: "It's the Null Object pattern, which removes the null check and the `if` from the calling code, so the caller is simpler to read.", why: "Correct pattern and benefit, but no word on whether the extra class is worth it here." },
        { grade: "weak", text: "Because an `if` always breaks the Open/Closed Principle, so each one should be replaced with a class of its own.", why: "Dogma. One local condition is often the better design, and saying otherwise worries interviewers." },
      ],
    },
    {
      id: "tb-two-threads",
      prompt: "Two web threads call `hold` for the same seat at the same moment. What goes wrong today, and what is the smallest correct fix?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "booking_impl.h", pattern: "if \\(!inventory_\\.isFree\\(show, seat\\)\\) return refuse\\(tix::Status::SeatUnavailable\\);[\\s\\S]*return grant\\(" },
        { file: "inventory.h", pattern: "The caller has checked that every seat exists and is free" },
      ],
      options: [
        { grade: "strong", text: "Both can see it free and both place a hold. Put the check and the placement under one lock; later, one lock per show.", detail: "It is a check-then-act race: both threads can pass `isFree` before either calls `place`, and both customers are told they have the seat. The maps are also not safe for concurrent writes. The smallest fix is one mutex held across the whole of `hold`, `holdBest`, `confirm` and `release`, with the reads locked too. The next step is one lock per show, since a request touches one show, but then the hold table and the id counter need protection of their own.", why: "Names the race, sets the critical section at the right size and knows what finer locks would leave exposed." },
        { grade: "ok", text: "It's a data race on the maps, so I'd add a mutex inside `Inventory` and lock it in each of its methods.", why: "It stops the maps from being corrupted, but `isFree` and `place` are still two separate steps, so the double hold remains." },
        { grade: "weak", text: "I would make the `booked` flag and the hold id of each seat atomic, so that all threads always see the latest value.", why: "Seeing the latest value does not help when the check and the write are separate, and a group of seats is not one atomic." },
        { grade: "red-flag", text: "Nothing goes wrong: only confirm sells a seat, and only one of them can confirm.", why: "One customer is told the seat is theirs, pays, and is refused. The hold was the promise." },
      ],
    },
    {
      id: "tb-lonely-seat",
      prompt: "The cinema now wants 'best seats' never to leave a single empty seat between groups. Where does that change go, and what do you ask first?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "seat_selector.h", pattern: "class CentreFirstSelector : public SeatSelector" },
        { file: "booking_impl.h", pattern: "CentreFirstSelector selector_;" },
      ],
      options: [
        { grade: "strong", text: "A new selector class. I ask if it's a ban or a preference: a ban can refuse a group that would otherwise fit.", detail: "The rule is about taste, so it is a new `SeatSelector`; holds, expiry and the inventory do not change. First I ask whether it is a hard rule or a preference, because a hard rule can turn away a group that fits, and whether it also applies to seats picked by hand, which do not go through the selector. One honest gap: `BookingImpl` holds a `CentreFirstSelector` by value, so I would inject the strategy through the constructor as the usage policy already is.", why: "Finds the seam, asks the question that changes the behaviour, and admits the selector is not injected yet." },
        { grade: "ok", text: "In the selector, as another field at the front of the candidate comparison, so runs that leave a gap lose to the others.", why: "A workable place for a preference, but it assumes that is what was meant and never asks." },
        { grade: "weak", text: "In `hold`, by refusing any request that leaves a gap, since every booking has to pass through there in the end.", why: "`holdBest` does not go through `hold`, and it changes hand-picked seats, which nobody asked for." },
      ],
    },
    {
      id: "tb-old-holds",
      prompt: "This process has been running for a month. What grows without limit in your code, and what do you do about it?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "inventory.h", pattern: "std::map<tix::HoldId, Hold> holds_;" },
        { file: "inventory.h", pattern: "hold\\.spent = true;" },
      ],
      options: [
        { grade: "strong", text: "The hold table: records are marked spent, never erased. Purge old ones, and clear the seats that still point at them.", detail: "`holds_` keeps every hold ever placed; confirm and release only mark them spent, and expired ones just stay. I would purge records some time after they end, on a timer or a few per request. Two details matter: a seat whose hold expired still stores that id and is looked up with `at`, so the purge has to clear those seats or the lookup must tolerate a missing id; and a purged hold answers `UnknownHold` instead of `HoldExpired`, so the grace period is part of the contract. Finished shows need the same treatment.", why: "Finds the leak, and the two things a careless purge would break: the dangling id and the reported status." },
        { grade: "ok", text: "The hold table grows forever. I'd erase each record as soon as it is confirmed, released or found to be expired.", why: "Finds the leak, but not that seats of an expired hold still refer to the erased id." },
        { grade: "weak", text: "Nothing leaks here, since every object is owned by a standard container and is freed by its destructor when we shut down.", why: "There is no leak in the C++ sense, but memory that is only freed at shutdown is a leak to whoever runs the service." },
        { grade: "weak", text: "I'd restart the service every night, which clears the table and any other state that has built up.", why: "All the state is in memory, so a restart also forgets every booking." },
      ],
    },
    {
      id: "tb-paid-late",
      prompt: "In production, some customers are charged but their hold expired seconds earlier. Product asks you to \"just make holds longer\". What do you say?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "inventory.h", pattern: "tix::Status confirm\\(tix::HoldId id, const std::string& user\\) \\{ return settle\\(id, user, true\\); \\}" },
        { file: "inventory.h", pattern: "return tix::Status::HoldExpired;" },
      ],
      options: [
        { grade: "strong", text: "Longer holds make it rarer, not gone, and lock up seats. I'd add a bounded paying state and an automatic refund.", detail: "I would agree on the goal, which is that nobody pays and gets nothing, and explain that a longer window only makes it rarer while abandoned checkouts block seats for longer. My proposal: when payment starts, the hold moves to a paying state, extended once up to a fixed maximum; a payment that still lands too late is refunded automatically, using an idempotency key. I would bring data: how late the payments are, and how many holds are abandoned. A slightly longer window today is a fair stopgap if we agree it is one.", why: "Restates the goal, gives the cost of the request, offers a complete fix with a stopgap, and asks for data." },
        { grade: "ok", text: "I'd double the window now, since it's one constructor argument, then watch the numbers for a week and adjust it again.", why: "A reasonable stopgap, but the failure remains and the cost to seat availability is not mentioned." },
        { grade: "weak", text: "I'd let confirm succeed for a short time after expiry, as long as nobody else has taken the seats in the meantime.", why: "That is a longer hold which other customers can see through, and a taken seat still ends in a charge with no ticket." },
        { grade: "red-flag", text: "The hold rule is in the agreed spec and our tests pass, so this is for the payment team to solve.", why: "The customer lost money across a boundary; at Staff level, that boundary is your problem." },
      ],
    },
  ],
};
