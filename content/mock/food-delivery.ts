import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "food-delivery",
  questions: [
    {
      id: "fd-discount-fee",
      prompt: "Food for 20 euros with a code for 50 % off. The kitchen accepts, then the customer cancels. What is the fee, and where is that decided?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "order_desk.h", pattern: "cost -= rule->discount->amount\\(cost\\);" },
        { file: "order_book.h", pattern: "food::Money food;\\s*// what the food costs after any discount" },
        { file: "food_impl.h", pattern: "fee_->feeFor\\(order\\.state, order\\.food\\)" },
      ],
      options: [
        { grade: "strong", text: "2.50 euros: a quarter of the 10 they'd have paid for food. The order stores the reduced price, so the fee rule needs no codes.", detail: "The discount is taken off when the order is placed, and the order keeps two numbers: the food after the discount (10.00) and the total with delivery (12.99). The fee rule gets the stage and the food and answers 25 % of 10.00, which is 2.50. It does not know that promo codes exist. If it used the menu price, the fee would be 5.00, and once the food is ready a customer would pay 20.00 for cancelling food that cost them 10.00.", why: "Gives the number, shows which stored value makes it come out right, and what the other base would do." },
        { grade: "ok", text: "2.50 euros. The contract says that the fee is a quarter of what the customer would really have paid for the food.", why: "Right number and right rule, but the question also asked where in the design it is decided." },
        { grade: "weak", text: "5 euros: the kitchen had begun to cook a meal worth 20, and the discount is something between us and the customer.", why: "A fair business argument, but the contract says otherwise, and the customer could pay more for cancelling than for eating." },
        { grade: "weak", text: "3.24 euros, which is a quarter of the order total of 12.99, as this is the amount that the customer saw on the screen.", why: "It charges part of a delivery that never took place. The delivery fee is never part of the cancellation fee." },
      ],
    },
    {
      id: "fd-two-collaborators",
      prompt: "The kitchen count listens to the order book, but the courier pool is called by hand in three operations. Why aren't both listeners?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "food_impl.h", pattern: "kitchens_\\.observe\\(id, from, to\\);" },
        { file: "food_impl.h", pattern: "couriers_\\.orderReady\\(id\\);[\\s\\S]*couriers_\\.orderDelivered\\(id\\);[\\s\\S]*couriers_\\.orderCancelled\\(id\\);" },
      ],
      options: [
        { grade: "strong", text: "The count only mirrors states. The pool hands out work, and I want that step visible. The price: a new exit may forget it.", detail: "The kitchen count is a pure function of the state changes, so listening is the safe choice: no exit from Accepted can forget it. The courier pool does something, it gives an order to a person, and with a direct call a reader of `ready` sees that happen and when. It is a judgement call. The cost is that a future way to end an order, such as a timeout, has to remember the pool. If more of those came, I would make the pool a listener too, and check one visible difference: today other listeners hear 'Ready' before a courier is assigned.", why: "Separates a derived number from an action, admits the risk of its own choice and says what would change it." },
        { grade: "ok", text: "Both could be listeners. The pool needs to be told about three events, and calling it directly was simpler to follow.", why: "Honest and correct, but it does not say why the kitchen count is the one that gained from listening." },
        { grade: "weak", text: "Observer is for outside code such as the live map. Inside one class, everything should be done with direct calls.", why: "The reference uses it inside, and for a good reason: a count kept by hand breaks with the next forgotten exit." },
      ],
    },
    {
      id: "fd-listener-calls-back",
      prompt: "Somebody adds a listener that cancels an order as soon as it becomes Ready. What does your code do?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "order_book.h", pattern: "order\\.state = to;\\s*for \\(const food::Listener& listener : listeners_\\) listener\\(id, from, to\\);" },
        { file: "food_impl.h", pattern: "food::OrderState::Ready\\);\\s*if \\(status == food::Status::Ok\\) couriers_\\.orderReady\\(id\\);" },
      ],
      options: [
        { grade: "strong", text: "It breaks: the cancel runs inside `ready`, which then gives the dead order to a courier. I'd queue events and send them last.", detail: "`move` calls the listeners while `ready` is only half done. The nested cancel succeeds and tells the pool, which has nothing to release yet. Then `ready` goes on and hands the cancelled order to a free courier, who can neither pick it up nor deliver it and stays busy for good. A listener that throws does similar harm: the order is Ready, but the pool never hears of it. The fix is to collect the events and call the listeners after the operation has finished. Until then the contract should say that listeners must not call back.", why: "Follows the nested call to the stuck courier, sees that exceptions have the same cause, and fixes the cause." },
        { grade: "ok", text: "Calling back into the system from a listener is risky, so I'd write in the contract that a listener must not do that.", why: "A useful rule, but it doesn't say what goes wrong, and nothing enforces it." },
        { grade: "weak", text: "It works: the order is already Ready when the listener runs, and a Ready order may be cancelled by its customer.", why: "The cancel itself is legal. The damage comes after it, when `ready` continues with what it believes is a live order." },
        { grade: "weak", text: "It would call itself without end and crash, so I'd add a flag that blocks any call made from inside a listener.", why: "There is no endless loop, since a cancelled order cannot be cancelled again. The flag might hide the real problem." },
      ],
    },
    {
      id: "fd-new-stage",
      prompt: "We want a stage 'Cooking' between Accepted and Ready. The table of moves is one edit. What else is wrong after that edit?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "fees.h", pattern: "default: return 0;" },
        { file: "kitchen_load.h", pattern: "if \\(from == food::OrderState::Accepted\\) --cooking_\\[restaurant\\];" },
      ],
      options: [
        { grade: "strong", text: "Two rules go wrong in silence: cancelling while Cooking is free, and the kitchen place is given back when cooking starts.", detail: "Both compile. The fee rule has a `default` that returns 0, so a customer could cancel food on the stove for nothing. And the kitchen count drops when an order leaves Accepted, which now means that it has just begun to cook, so a full kitchen accepts more. I would ask what the fee should be, have the count cover both stages, and replace the `default` with the listed states, so the compiler warns about the next new stage. Apart from that it is a new enum value, two rows in the table and one operation.", why: "Finds both rules that silently change meaning and makes the next such change visible to the compiler." },
        { grade: "ok", text: "The enum gets a value, the API gets a method for the kitchen to call, and the tests need to cover all the new illegal moves.", why: "All true and needed, but these are the parts that the compiler or a test would remind you of anyway." },
        { grade: "weak", text: "Nothing else: the lifecycle is one table and each operation asks it, which is the point of the Open/Closed Principle.", why: "The table decides which moves are legal. Fees and kitchen places look at the state too, and they are now wrong." },
      ],
    },
    {
      id: "fd-free-delivery",
      prompt: "Marketing wants a code for free delivery. Can you add it as another `Discount` class?",
      dimension: "extensibility",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "promos.h", pattern: "virtual food::Money amount\\(food::Money food\\) const = 0;" },
        { file: "order_desk.h", pattern: "const food::Money total = cost \\+ food::kDeliveryFee;" },
      ],
      options: [
        { grade: "strong", text: "Not honestly: a `Discount` sees only the food. I'd let a promo answer with two amounts, one off the food and one off delivery.", detail: "The interface gets the food price and returns an amount off the food, and the delivery fee is added afterwards. So this request breaks an assumption instead of extending a list. I would change the interface once, so that a promo returns a reduction for the food and one for delivery; the two existing classes return 0 for the second. Taking 2.99 off the food looks the same on most bills, but it fails for food under 2.99 and lowers the cancellation fee, which is based on the food.", why: "Sees that the interface does not fit, widens it in one step and knows why the tempting shortcut is wrong." },
        { grade: "ok", text: "Almost: I'd add a class that returns 299 as the amount off the food, and the total comes out right for nearly any order.", why: "The total is right when the food costs at least 2.99, but the cancellation fee is then calculated from the wrong base." },
        { grade: "weak", text: "I'd add an `if` for that code in the order desk which leaves out the delivery fee when it builds the total.", why: "It works for one code. The next one (half-price delivery) adds another `if`, and the codes now live in two places." },
        { grade: "weak", text: "Yes, that's what the Strategy is for: every new kind of promo is one new class and nothing else needs to change.", why: "Recites the pattern without looking at the signature, which has no way to express this." },
      ],
    },
    {
      id: "fd-kitchen-leak",
      prompt: "A kitchen shows 'full' although nobody is cooking. Which tests would have caught that before the release?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "kitchen_load.h", pattern: "if \\(to == food::OrderState::Accepted\\) \\+\\+cooking_\\[restaurant\\];" },
        { file: "food_impl.h", pattern: "if \\(!kitchens_\\.hasRoom\\(restaurant\\)\\) return food::Status::KitchenFull;" },
      ],
      options: [
        { grade: "strong", text: "One place, and each way out of Accepted: ready and cancel. The next accept must work, and a later cancel must not free two.", detail: "With a kitchen of one place, I take each exit from Accepted in turn. After `ready`, the next accept works; after a cancel from Accepted, it works too. The opposite mistake needs a test as well: an order that is already Ready gave its place back, so cancelling it must not free a second one. Then I would add a random test: run many operations and compare the count with the number of orders that are in Accepted right now. That one also covers exits which somebody adds later.", why: "Lists every exit, tests the mistake in both directions and ends with an invariant that outlives today's code." },
        { grade: "ok", text: "Fill the kitchen, mark one order as ready, and check that one more order can be accepted and that the one after it can't.", why: "A good test for the usual path. The leak is usually on the other one: cancelling while the kitchen cooks." },
        { grade: "weak", text: "A load test with thousands of orders, since a counter like this only goes wrong when the system is under pressure.", why: "It may show that something leaks, but not where. The bug appears with one place and two orders." },
        { grade: "weak", text: "None, but a job that sets the count back to zero each night would keep the kitchens open until it is fixed.", why: "It hides the fault, and resets a count that may be right for orders still cooking." },
      ],
    },
    {
      id: "fd-same-courier",
      prompt: "Couriers complain that Ada gets nearly every order on quiet days while Bob waits. What do you tell them, and what do you change?",
      dimension: "communication",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "courier_pool.h", pattern: "for \\(auto& \\[name, held\\] : holding_\\) \\{\\s*if \\(held != food::kNoOrder\\) continue;" },
      ],
      options: [
        { grade: "strong", text: "They're right: a free courier is picked by lowest name. I'd ask what they call fair; longest waiting first is a small change.", detail: "The rule is in our contract: the free courier with the lowest name gets the order. It was chosen to make results repeatable and not to be fair, so on a quiet day Ada wins each time. I would say that openly and ask what fair means to them: longest waiting first, or equal pay over a day? The first is a change inside the courier pool, which would keep free couriers in a queue, and nothing outside it moves. It does change documented behaviour and its tests, so product should agree to it.", why: "Admits the cause in plain words, asks which fairness is meant and knows both the size and the owner of the change." },
        { grade: "ok", text: "I'd pick a free courier at random. Over a few weeks everyone then gets about the same number of orders.", why: "It spreads the work, but tests need an injected random source now, and nobody asked the couriers what they want." },
        { grade: "weak", text: "I'd explain that the order follows the specification, and that the couriers should raise it with the product team.", why: "Correct and no help. The people affected get no explanation, and product hears about it late." },
        { grade: "red-flag", text: "The system treats all of them the same, so Ada must be faster at delivering than Bob is.", why: "Blames a user for a rule in our own code, which one look at the loop would have shown." },
      ],
    },
    {
      id: "fd-slow-map",
      prompt: "The live-map team wants to subscribe and send a network request from their listener. Do you let them?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "order_book.h", pattern: "for \\(const food::Listener& listener : listeners_\\) listener\\(id, from, to\\);" },
        { file: "food_impl.h", pattern: "void subscribe\\(food::Listener listener\\) override" },
      ],
      options: [
        { grade: "strong", text: "Not in the listener: kitchens would wait for their server. They get a queue of events, with order ids and versions to sort by.", detail: "Listeners run inside the call, so if their server needs two seconds, pressing 'accept' takes two seconds, and if it throws, the operation stops halfway. I would offer them what they need in another form: our listener writes each event to a queue, and their consumer reads it at its own pace. We agree on the contract together: an event may arrive twice, each has the order id and a version, and the map may lag by some seconds. If they need it this week, a small in-memory queue with its own thread is a fair first step, as long as we say that it loses events on a restart.", why: "Explains the cost in the kitchen's terms, offers a way that works, and states its guarantees and a stopgap with its limits." },
        { grade: "ok", text: "Only if the request has a short timeout of maybe 100 ms and all its errors are caught inside of their listener.", why: "It limits the damage, but every kitchen still pays up to 100 ms per step, and lost updates are never sent again." },
        { grade: "weak", text: "Yes, this is what the observer is for. We don't need to know what a listener does, as they're fully decoupled from us.", why: "The code is decoupled, the time is not: a synchronous call waits for the slowest listener." },
        { grade: "red-flag", text: "No. Their map is their own problem, and they can read our database directly if they need the data.", why: "It refuses without an alternative, and reading our tables couples them to us more than any listener would." },
      ],
    },
  ],
};
