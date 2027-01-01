import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "hotel-booking",
  questions: [
    {
      id: "hb-which-room",
      prompt: "You store only how many rooms are taken each night. Could you accept a stay that would force the guest to change rooms halfway?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "room_calendar.h", pattern: "std::map<long long, int> taken_;" },
        { file: "room_calendar.h", pattern: "free = std::min\\(free, rooms_ - takenOn\\(night\\)\\);" },
      ],
      options: [
        { grade: "strong", text: "No, if the room is chosen at check-in: any free room will do, and if every night has space, one is always free.", detail: "Take two rooms, Ann on nights 1 and 2, Bob on nights 3 and 4, and Cem on all four. If I had put Ann in room 1 and Bob in room 2 when they booked, Cem would have to move. With counts, nobody has a room yet: on day 1 Ann and Cem arrive and get one each, and on day 3 Bob takes the one that Ann left. This works in general. When a guest arrives, the others in the house are all there on that night, and the count says that they are fewer than the rooms. It stops working when guests extend a stay or ask for room 12, and then I need real assignments.", why: "Shows that late assignment is what makes counts enough, argues it in general, and knows when it ends." },
        { grade: "ok", text: "It could happen in theory, so I'd also store the room number with each booking and look for one that's free every night.", why: "Safe, but fixing the room at booking is what creates the problem: some stays are then refused although there is space." },
        { grade: "weak", text: "Yes, but that's rare, and the reception can sort it out with the guest when it happens.", why: "With rooms chosen at check-in it cannot happen. The answer accepts a problem the design does not have." },
        { grade: "weak", text: "No, because availability is the minimum over the nights, so there is a free room on each one of them.", why: "Free on each night is not the same room on each night. That gap is what the question is about." },
      ],
    },
    {
      id: "hb-price-kept",
      prompt: "A guest books two nights at 100 euros. Then you add a season at 300. They cancel under a 50 % tier. How much do they get back?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "reservation_book.h", pattern: "The total is fixed at booking time and never recomputed" },
        { file: "hotel_impl.h", pattern: "refunds_->refund\\(reservation->total," },
      ],
      options: [
        { grade: "strong", text: "100 euros, half of the 200 they booked at. The reservation stores its total; only later quotes see the season.", detail: "Booking works out the total once and stores it in the reservation: 200 euros. The refund policy gets that number and the days that are left, and never asks for prices. If cancelling priced the stay again, the same guest would get 300 euros back, more than the whole stay cost. The rule behind it: what was agreed is a fact and gets stored, while what something costs today is a question and gets calculated.", why: "Gives the number, shows the loss that the other way would cause, and turns it into a rule that helps elsewhere." },
        { grade: "ok", text: "100 euros. A price that has been agreed shouldn't change, so the refund goes by what the guest paid for the stay.", why: "Right, and the right principle. It leaves out where the design makes sure of it." },
        { grade: "weak", text: "300 euros, since the stay is now worth 600, and the policy works with the current prices of these two nights.", why: "The hotel would pay out more than it was ever going to receive." },
        { grade: "weak", text: "I'd stop anyone from adding a season for nights that are already booked, and then the question can't come up.", why: "One booking in August would then block every price change for August." },
      ],
    },
    {
      id: "hb-last-room",
      prompt: "One room is left. At the same moment, one guest books nights 10 to 12 and another 12 to 14. What goes wrong, and what do you lock?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "hotel_impl.h", pattern: "if \\(calendar->second\\.freeFor\\(stay\\) < 1\\) return refuse\\(hotel::Status::SoldOut\\);\\s*calendar->second\\.take\\(stay\\);" },
        { file: "room_calendar.h", pattern: "The caller has checked freeFor\\(stay\\) >= 1" },
      ],
      options: [
        { grade: "strong", text: "Both see night 12 free and both take it. One lock per room type, held from the check until all the nights are taken.", detail: "The stays share only night 12, and that is enough: both checks pass, both calls take it, and the count goes to 2 of 1. The check and the taking of all nights have to be one step. A lock per room type is the right size, as a booking touches one type and at most 30 nights, which is quick. The maps for reservations and seasons are shared by all types, so they need a lock of their own. In a database I would update one row per night, only where the count is still below the number of rooms, in date order and in one transaction that is undone if any night fails.", why: "Finds the shared night, picks a lock that covers check and take, and carries the idea over to a database." },
        { grade: "ok", text: "The last room is sold twice. I'd put one mutex around the whole of `book`, so only one booking runs at any time.", why: "Correct and a fine first version. At Senior level, say what it costs: a booking for a single waits for one for a suite." },
        { grade: "weak", text: "I'd lock each night while I take it, so nobody else can change the count of that same night at that moment.", why: "The check has already passed for both guests by then. And a failure on a later night leaves the earlier ones taken." },
        { grade: "weak", text: "Nothing goes wrong, as the two stays are different date ranges and so they don't touch the same entry.", why: "Night 12 is in both. Check-in on the 12th and check-out on the 12th would be fine; two nights on the 12th are not." },
      ],
    },
    {
      id: "hb-overlap-tests",
      prompt: "You have five minutes left for tests of `available` and `book`. Which cases do you write?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "stay_range.h", pattern: "long long endDay\\(\\) const \\{ return out_; \\}" },
        { file: "room_calendar.h", pattern: "--taken_\\[night\\];" },
      ],
      options: [
        { grade: "strong", text: "One leaves the day another arrives; a full night in the middle refuses and takes nothing; a cancel gives back just one room.", detail: "Each case aims at a mistake that is easy to make. Back to back, with one room: a stay from 10 to 12 and one from 12 to 14 must both work, or the check-out day is counted as a night. Full in the middle: if only night 11 is sold out, a stay from 10 to 13 is refused, and nights 10 and 12 must still be free afterwards. And cancelling: with two guests in two rooms on the same night, one cancel must free one room and not both. If there is a minute left, I add check-in today, which is allowed, and yesterday, which is not.", why: "Each test is tied to a specific likely bug, and the refusal is checked for side effects." },
        { grade: "ok", text: "A normal booking, a hotel that is sold out, an unknown room type and an empty guest name, so each status is covered.", why: "Good for the contract, but all of these pass with an off-by-one in the nights, the most likely bug here." },
        { grade: "weak", text: "I'd book the same room type a thousand times with random dates and make sure that the program doesn't crash.", why: "Overbooking doesn't crash. A random test needs something to compare with, such as a simple count per night." },
      ],
    },
    {
      id: "hb-cheaper-no-refund",
      prompt: "The hotel wants a second rate: 10 % cheaper, but never refunded. Guests pick one when they book. What has to change?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "hotel_impl.h", pattern: "std::unique_ptr<RefundPolicy> refunds_;" },
        { file: "refund_policy.h", pattern: "class NoRefund : public RefundPolicy" },
        { file: "reservation_book.h", pattern: "struct Reservation \\{\\s*std::string guest;\\s*std::string type;\\s*StayRange stay;\\s*hotel::Money total;\\s*\\};" },
      ],
      options: [
        { grade: "strong", text: "Today one policy covers the whole hotel. Each reservation must remember its own terms, chosen and stored at booking.", detail: "The policies exist already: `NoRefund` for the cheap rate, the tiers for the normal one. What is wrong is who holds them: the hotel has one for everybody. I would add a rate plan, which is a price factor and a refund policy, and store in the reservation which plan it was made with. Cancelling asks that plan. I have one question for you: if the hotel changes its tiers next month, do old bookings keep the old ones? I assume so, because that is what the guest agreed to, and then plans have to be versioned and never edited.", why: "Sees that ownership is the problem and not the algorithm, and asks the question that decides how plans are stored." },
        { grade: "ok", text: "A flag on the reservation. If it's set, the price is 10 % lower, and cancelling returns 0 instead of asking the policy.", why: "It works for two rates. The third one (half back, 5 % off) turns the flag into a chain of conditions." },
        { grade: "weak", text: "I'd run a second hotel object with the `NoRefund` policy and book the cheap rate there, so no code has to change.", why: "Both objects would sell the same rooms without knowing of each other, and the hotel would be overbooked." },
        { grade: "weak", text: "It's a new subclass of `RefundPolicy`, since that's the Strategy we prepared for rules like this one.", why: "That class already exists. A new strategy does not help while the hotel can hold only one." },
      ],
    },
    {
      id: "hb-weekend",
      prompt: "Weekend nights should cost 20 % more. Where does that go, and is it another `RateRule`?",
      dimension: "extensibility",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "pricing.h", pattern: "virtual std::optional<hotel::Money> rateFor\\(const std::string& type, long long night\\) const = 0;" },
        { file: "pricing.h", pattern: "return seasonal\\.has_value\\(\\) \\? \\*seasonal : \\*base_\\.rateFor\\(type, night\\);" },
      ],
      options: [
        { grade: "strong", text: "Not a `RateRule`: those replace a price, this one changes it. It goes into `nightly`, so quote and booking both get it.", detail: "A `RateRule` answers with a full price, and the first one that answers wins. 'Plus 20 %' needs to know the price it starts from, so it is a second kind of rule: an adjustment applied to whichever rate was found. `nightly` is the right place, as `quote` and `book` both end up there and cannot disagree. I would ask two things first: does it also apply on top of a season, and is it rounded per night or once for the stay? The days are plain numbers, so somebody also has to say which of them are weekends.", why: "Reads the interface properly, finds the one place shared by quote and booking, and asks about the open cases." },
        { grade: "ok", text: "I'd add a season for every weekend of the year with the higher rate. That needs no new code at all.", why: "A usable workaround today. It freezes the percentage into prices, and replaces a summer season on those nights." },
        { grade: "weak", text: "In `book`, after the total is known: count the weekend nights of the stay and add 20 % for each of them.", why: "`quote` would still show the old price, so guests would pay more than they were shown." },
        { grade: "weak", text: "Yes: a new `RateRule` for weekends that returns the base rate times 1.2, asked before the other two.", why: "It hides the season on weekends, so a Saturday in a 300 euro week could cost 120." },
      ],
    },
    {
      id: "hb-whose-day",
      prompt: "The full refund ends 7 days before check-in. A guest in Lisbon cancels a hotel in Tokyo late on the last evening. Who decides if it's in time?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "stay_range.h", pattern: "long long daysUntilStart\\(long long today\\) const \\{ return in_ - today; \\}" },
        { file: "hotel_impl.h", pattern: "const long long today = clock_->today\\(\\);" },
      ],
      options: [
        { grade: "strong", text: "The hotel's calendar. In Tokyo it's already the next day, 6 days before, so it's late. We must show that deadline.", detail: "Our code never sees a time zone. It subtracts two day numbers, so the injected clock has to give the date at the hotel. In the evening in Lisbon it is already tomorrow in Tokyo, so 6 days are left and the full refund is gone. That is defensible, as check-in is a date at the hotel, but it must not be a surprise: the booking should show the deadline as a moment, in the guest's own time. The clock belongs to one hotel, so a system with hotels in many zones needs one clock for each, not the date of the server.", why: "Says which calendar counts and why, finds the clock as the place that decides, and thinks of the guest." },
        { grade: "ok", text: "The hotel's date, since our clock interface returns only a day number and the hotel is the one who provides it.", why: "Right, but it does not notice that the guest is a day off, or that they should have been told." },
        { grade: "weak", text: "We should store everything in UTC and compare the two times, so that there are no problems with time zones.", why: "UTC is good for moments. A check-in date is not a moment until you know the hotel's zone, so this moves the line for everybody." },
        { grade: "red-flag", text: "The guest's phone sends its local date with the request, and we use that one, as it's the fairest for them.", why: "The caller now picks the date that decides about money. Anyone can set a phone back by a week." },
      ],
    },
    {
      id: "hb-overbook",
      prompt: "The revenue manager wants to sell 5 % more rooms than exist, because some guests never show up. How do you respond?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "room_calendar.h", pattern: "explicit RoomCalendar\\(int rooms\\) : rooms_\\(rooms\\) \\{\\}" },
        { file: "hotel_impl.h", pattern: "RoomCalendar\\(rooms\\)" },
      ],
      options: [
        { grade: "strong", text: "It can pay off. I'd compare an empty room with turning a guest away, set it per type, and agree what happens to that guest.", detail: "The code is the small part: the calendar would allow the rooms plus an allowance, per type and per night. The decision needs numbers that we should collect together: how often guests stay away, by type and season, what an empty room costs, and what it costs to send somebody to another hotel, including the review they write. A flat 5 % is wrong for small types, as with four rooms it is either nothing or a whole room. I would start with one large type where many guests stay away, keep the allowance at 0 elsewhere, and not start before the reception has a plan for the guest without a room.", why: "Takes the goal seriously, names both costs, sees that 5 % cannot fit every type, and limits the first step." },
        { grade: "ok", text: "Airlines do this too. I'd add an allowance per room type to the calendar, and the hotel can set it as it likes.", why: "The right place and a useful setting, but there is no word about the guest who arrives to a full house." },
        { grade: "weak", text: "We can do that today without new code: they register 105 rooms in the system instead of the 100 they have.", why: "From then on nobody can tell what the hotel really has: 'sold out', reports and the reception all work with a false number." },
        { grade: "red-flag", text: "I'd refuse. The system's most important rule is that a room is never sold twice, and I won't break it.", why: "The rule serves the business, and its owner wants to change it on purpose. They need the risks explained, not a veto." },
      ],
    },
  ],
};
