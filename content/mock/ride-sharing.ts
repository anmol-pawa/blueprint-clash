import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "ride-sharing",
  questions: [
    {
      id: "rs-surge-read",
      prompt: "Two drivers are online and both are free. A rider asks for a ride of 4 blocks. What does it cost with surge pricing, and why not more?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "ride_impl.h", pattern: "const ride::Money fare = fares_->quote\\([\\s\\S]*roster_\\.setBusy\\(\\*driver, true\\);" },
        { file: "fare_policy.h", pattern: "kMediumLoad = 50;" },
      ],
      options: [
        { grade: "strong", text: "810 cents, the normal fare. Demand is read before this trip takes a driver, so the city still counts as 0 % busy.", detail: "The normal fare is 310 + 4 x 125 = 810 cents. The order of two lines decides the rest: the fare is quoted first, and only then is the driver marked busy. If I swapped them, this rider's own trip would make one of two drivers busy, that is 50 %, and the fare would be 1215. A rider should pay for the demand they found, not for the demand they caused. The fare is then stored on the trip, so it cannot move afterwards.", why: "Gives the number, names the ordering that decides it, and shows what the swapped order would charge." },
        { grade: "ok", text: "810 cents, since nobody else is riding at that moment and the multiplier only starts once half of the drivers are busy.", why: "The right number and threshold, but it misses that the order of two statements protects it." },
        { grade: "weak", text: "1215 cents: one of the two drivers is now on a trip, so the city is half busy and the multiplier is 150 %.", why: "This counts the rider's own trip as demand, which is the bug the order of the statements avoids." },
        { grade: "red-flag", text: "It depends on when the trip ends, because the final fare uses the demand at the drop-off.", why: "The rider was promised a price at the start. A fare that changes during the ride breaks the contract." },
      ],
    },
    {
      id: "rs-lifecycle-table",
      prompt: "Your trip states live in one table of allowed moves. Why not the State pattern, with a class for each stage?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "trip_ledger.h", pattern: "static bool allows\\(ride::TripState from, ride::TripState to\\)" },
        { file: "trip_ledger.h", pattern: "if \\(!TripLifecycle::allows\\(trip->state, to\\)\\) return ride::Status::InvalidState;" },
      ],
      options: [
        { grade: "strong", text: "Stages differ only in which moves are legal, and five rows of data say that. Classes pay off once stages behave differently.", detail: "There are five legal moves, and every operation asks the same table, so a reader sees the whole state machine at once and a test can walk every illegal pair. With the State pattern I would write five classes whose methods mostly return `InvalidState`. I would change my mind when a stage gets behaviour of its own, for example if waiting at the pickup started to cost money per minute and driving had a different meter.", why: "Names what varies (data, not behaviour), the benefit for reading and testing, and when the answer would change." },
        { grade: "ok", text: "A table is shorter and easier to read. With so few states, a class for each one would be a lot of code for very little gain.", why: "True, but size is not the deciding factor: what matters is whether the stages behave differently." },
        { grade: "weak", text: "The State pattern needs virtual calls and heap allocations, and the table avoids that cost for every step of every trip.", why: "The cost is far too small to matter here. An interviewer hears a performance reason for a design question." },
        { grade: "weak", text: "I ran out of time. With ten more minutes I'd have written the State pattern, as it's the proper solution for this.", why: "Apologises for the better design. Being able to defend a simple choice is part of the grade." },
      ],
    },
    {
      id: "rs-decline-owner",
      prompt: "Bob declines a trip. Where do you remember that, and may Bob get the next request that comes in a second later?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "trip_ledger.h", pattern: "std::set<std::string> declinedBy;" },
        { file: "ride_impl.h", pattern: "trip->declinedBy\\.insert\\(driver\\);\\s*roster_\\.setBusy\\(driver, false\\);" },
        { file: "matcher.h", pattern: "if \\(declinedBy\\.count\\(candidate\\.name\\) == 0\\) candidates\\.push_back\\(candidate\\);" },
      ],
      options: [
        { grade: "strong", text: "On the trip, as a set of names. Bob is free at once and may get any other trip, just never this one again.", detail: "'Bob turned down trip 7' is a fact about the trip, so the trip holds it. Bob is marked free in the same call, and the next request can go to him. Re-matching uses the same matcher as a new request; the decliners are filtered out of its candidates, so the matcher does not know that declining exists. The set also ends with the trip, so nothing has to clear it later.", why: "Puts the fact where it belongs and shows two things that follow: no clean-up, and an unchanged matcher." },
        { grade: "ok", text: "On the trip. Re-matching skips everyone on that list, so the same driver isn't asked again and again about the same ride.", why: "The right place and the right reason, but it leaves out whether Bob is free for others, which was half the question." },
        { grade: "weak", text: "On the driver, as a pause of thirty seconds during which Bob gets no requests, so that he can't be asked again at once.", why: "It blocks Bob for riders he would accept, needs a timer, and he may be offered the same trip after the pause." },
        { grade: "weak", text: "Nowhere. The nearest driver is picked again, and if that is still Bob he can simply decline a second time.", why: "Nothing has changed, so Bob is the nearest again and the trip never leaves him." },
      ],
    },
    {
      id: "rs-six-seats",
      prompt: "Riders can now ask for a six-seat car. What changes in your design, and what do you ask me before you write anything?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "matcher.h", pattern: "if \\(declinedBy\\.count\\(candidate\\.name\\) == 0\\)" },
        { file: "roster.h", pattern: "struct Candidate \\{\\s*std::string name;\\s*ride::Point at;\\s*\\};" },
        { file: "fare_policy.h", pattern: "struct Demand \\{\\s*int online;\\s*int busy;\\s*\\};" },
      ],
      options: [
        { grade: "strong", text: "A filter on candidates, beside the decliners. I ask if a big car may serve a small request, and if surge counts per type.", detail: "Who may take a trip is a filter; who is best is the matcher. The car type belongs to the first, so the driver, the candidate and the trip carry it and `pickFree` drops cars that are too small. `NearestMatcher` does not change, and because a declined trip goes through the same function, it gets the rule as well. Two questions decide behaviour: may a six-seat car serve a normal request, which leaves fewer for groups, and is demand counted per type? If it is, the roster's two counts need the type as an argument.", why: "Separates eligibility from ranking, covers the re-match path and asks the two questions that change the outcome." },
        { grade: "ok", text: "A new matcher that skips cars which are too small and then picks the nearest one. The factory would choose that matcher.", why: "It works, but it mixes a rule about who is allowed with one about who is best, so each future ranking has to repeat it." },
        { grade: "weak", text: "I'd make a subclass of the trip for large cars, which overrides the matching and the price for six-seat rides.", why: "A trip is a record here; it neither matches nor prices. The next option (pets, child seats) multiplies the subclasses." },
        { grade: "weak", text: "I'd run a second copy of the whole system for large cars, so that the existing code doesn't have to change.", why: "A rider could then have two open trips, and a large car could never serve a normal request." },
      ],
    },
    {
      id: "rs-same-driver",
      prompt: "Two riders ask at the same moment and both are matched with Ada. How can that happen in your code, and how do you fix it?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "ride_impl.h", pattern: "pickFree\\(\\*matcher_, roster_, pickup, \\{\\}\\);[\\s\\S]*roster_\\.setBusy\\(\\*driver, true\\);" },
      ],
      options: [
        { grade: "strong", text: "Both see Ada free before either marks her busy. Lock from the choice to the mark; later, mark 'if still free' and retry.", detail: "Choosing a driver and marking her busy are two steps, so a second thread can choose in between. The smallest fix is one mutex held over the whole of `requestRide`, and over the other calls that change the roster, such as `decline` and `complete`. When one lock for a city is too slow, I let searches run on slightly old data and make the claim itself atomic: mark Ada busy only if she is still free, and if that fails, take the next candidate. That version needs no lock for the search.", why: "Names check-then-act, gives a correct small fix and a next step that stays correct without a long lock." },
        { grade: "ok", text: "It's a race. I'd put a mutex in the roster and lock it inside each method, so no two threads read or write it at once.", why: "The map is safe then, but the list of free drivers and the busy mark are still two separate calls, so Ada is matched twice." },
        { grade: "weak", text: "I'd check again at the end whether Ada has two trips, and cancel the later one if that turns out to be the case.", why: "Both riders have already been told that Ada is coming. Repair after the promise is the worst moment." },
        { grade: "red-flag", text: "The chance of two requests in the same millisecond is tiny, so I wouldn't spend time on it in this design.", why: "With enough requests it happens daily, and busy hours near one driver make it more likely." },
      ],
    },
    {
      id: "rs-slower-weekly",
      prompt: "The same server handles the same load, but `requestRide` gets slower every week. What in your code explains that?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "trip_ledger.h", pattern: "bool riderIsTravelling\\(const std::string& rider\\) const \\{\\s*for \\(const auto& \\[id, trip\\] : trips_\\)" },
        { file: "ride_impl.h", pattern: "trip->state = ride::TripState::Cancelled;[\\s\\S]*trip->state = ride::TripState::Cancelled;" },
      ],
      options: [
        { grade: "strong", text: "Each request scans every trip ever made to see if the rider has an open one. I'd keep an index of open trips by rider.", detail: "`riderIsTravelling` walks the whole ledger, and the contract says that trips are never forgotten, so the scan grows for ever while the load stays the same. The fix is a map from rider to open trip, written when a trip opens and erased when it ends. The catch: a trip ends in three places today (complete, cancel, and a decline that finds nobody), and two of them set the state directly. I would first send all changes through one function in the ledger, and keep the index there.", why: "Finds the scan, respects the contract, and sees that the index is only safe once all endings share one path." },
        { grade: "ok", text: "The ledger never deletes trips, so the scan over them grows. I'd move finished trips to an archive after each ride.", why: "The cause is right. Archiving works too, if `trip()` still finds the old ones, which the answer does not mention." },
        { grade: "weak", text: "It is the search for the nearest driver, which looks at each of them. I'd put the drivers into a grid of cells.", why: "That scan is real, but it depends on the number of drivers, which did not grow. It does not explain the symptom." },
        { grade: "weak", text: "Probably memory fragmentation from all the small strings, so I'd add a pool allocator and then measure it again.", why: "A guess with a complicated cure. Measuring first would have pointed to the scan." },
      ],
    },
    {
      id: "rs-surge-tests",
      prompt: "How do you test the surge multiplier without registering a hundred drivers?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "fare_policy.h", pattern: "static int multiplierPercent\\(const Demand& demand\\)" },
        { file: "fare_policy.h", pattern: "demand\\.online > 0 \\?" },
      ],
      options: [
        { grade: "strong", text: "The policy takes two numbers, so I pass 49, 50, 79 and 80 busy of 100, plus one test through the API for the timing.", detail: "`SurgeFare` sees only a distance and a `Demand` of two counts, so the edges are a small table: 49 of 100 gives 100 %, 50 gives 150 %, 79 still 150 % and 80 gives 200 %, and zero drivers online must not divide by zero. What this cannot show is which demand the facade passes in. So one test goes through the public API: with two free drivers the first ride costs the normal fare, and a second ride, with one of two busy, costs 1.5 times as much.", why: "Uses the pure function for the edges, and knows which mistake only a test through the API can catch." },
        { grade: "ok", text: "I'd register five drivers, put them on trips one after another, and check that the fare goes up at the right moments.", why: "It reaches 80 % exactly (4 of 5), but not the values just below a limit, such as 49 or 79." },
        { grade: "weak", text: "I'd test one quiet city and one very busy city. If both of those are right, the cases in between must be right as well.", why: "The mistakes are at the limits: `>` in place of `>=` passes both of these tests." },
      ],
    },
    {
      id: "rs-pickup-limit",
      prompt: "Riders are refused although free drivers are around. Product wants to raise the pickup limit from 10 to 20 blocks. What do you say?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "matcher.h", pattern: "if \\(blocks > ride::kMaxPickupDistance\\) continue;" },
        { file: "matcher.h", pattern: "class NearestMatcher : public Matcher" },
      ],
      options: [
        { grade: "strong", text: "It may help, with longer waits. I'd first check how many refusals come from taking the nearest driver one rider at a time.", detail: "I would agree on the goal, fewer refusals, and then separate two causes. One is real distance, and there the limit trades a refusal for a long wait and probably more cancellations. The other is our matching order. Say Bob is at block 3 and Ada at 12. A rider at 4 gets Bob; the next rider, at 0, is 12 blocks from Ada and is refused. Had the first rider got Ada, both would have a car. Collecting requests for a few seconds and matching them together fixes that, at the price of a short delay. I would replay a week of requests with both changes and bring the numbers.", why: "Accepts the goal, states the cost of the request, finds a second cause with an example and proposes a way to decide." },
        { grade: "ok", text: "I'd make the limit a setting for each city, raise it in one of them for a week, and compare the refusals and the waiting times.", why: "A sound experiment that measures the cost as well, but it never asks why riders are refused." },
        { grade: "weak", text: "Sure, it's a single constant. I can change it today, and we raise it again if riders are still being refused.", why: "Quick, but nobody mentions that drivers may now travel up to twice as far without being paid for it." },
        { grade: "red-flag", text: "The limit is in the agreed contract and the tests pin it, so the requirement would have to be changed formally first.", why: "Hides behind the process. Product is asking for exactly that change and needs help to judge it." },
      ],
    },
  ],
};
