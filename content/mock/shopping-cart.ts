import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "shopping-cart",
  questions: [
    {
      id: "sc-shown-charged",
      prompt: "The page shows a total of 18 euros and the customer presses 'buy'. What makes sure that they are charged 18?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "shop_impl.h", pattern: "const cart::Money charged = total\\(customer\\);" },
        { file: "shop_impl.h", pattern: "orders_\\.record\\(Order\\{customer, lines, charged\\}\\)" },
      ],
      options: [
        { grade: "strong", text: "`checkout` calls the same `total`. If the cart changes in between, I'd send the shown total along and refuse on a mismatch.", detail: "There is one pricing function. The page calls `total`, and `checkout` calls it again and records exactly that number in the order, so a new discount cannot be forgotten in one of the two. That covers the rules, but not time: the customer may have added something on another device, and the page still shows 18. For that I would pass the total the customer saw with the checkout and refuse if it differs, so they can look again. It is one more parameter and one more status.", why: "Separates two risks, different rules and an old page, and says honestly that only the first is covered today." },
        { grade: "ok", text: "Both the page and the checkout use the same function for the price, so the two numbers can't be different.", why: "The main point, and right for an unchanged cart. A page that was opened ten minutes ago can still be wrong." },
        { grade: "weak", text: "The page sends the 18 euros along with the order, and we charge that amount, since it's what the customer agreed to.", why: "A browser can send any number. The server must decide the price, and use the sent one only to compare." },
        { grade: "weak", text: "There are tests that compare the total on the page with the amount charged for lots of different carts.", why: "Tests help, but a design with one function removes the mistake instead of looking for it." },
      ],
    },
    {
      id: "sc-stack-order",
      prompt: "A cart of 100 euros has two stackable coupons: 10 % off and 5 euros off. What does the customer pay?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "pricer.h", pattern: "for \\(const Discount\\* discount : discounts\\) running -= discount->reduction\\(basket, running\\);" },
        { file: "coupon_book.h", pattern: "attached\\.push_back\\(code\\);" },
      ],
      options: [
        { grade: "strong", text: "It depends on which was attached first: 85 if it was the 10 %, 85.50 if it was the 5 euros. Each works on what is left.", detail: "The pricer goes through the coupons in the order in which they were attached, and each works on what the earlier ones left. 10 % first: 100, 90, 85. 5 euros first: 100, 95, 85.50. Both follow our contract. It is easy to explain and to replay, but two customers with the same coupons can pay different amounts, and support will hear about it. The alternatives are a fixed order, such as percentages first, or the cheapest order for the customer. Either would be a sort in front of this loop.", why: "Works out both results, names the rule, and sees the complaint it will cause and where to change it." },
        { grade: "ok", text: "85 euros: first the 10 % comes off, which leaves 90, and after that the 5 euros come off the rest.", why: "One of two right answers. It misses that the order of attaching decides, which is what the question tests." },
        { grade: "weak", text: "85 euros in any order, as both coupons are calculated from the 100 euros and then taken off together.", why: "That would be a different rule. In this contract, a percentage is taken from what is left." },
        { grade: "weak", text: "90 euros: only the better one of the two coupons counts, because a cart can have just one of them.", why: "That was true before the second change request, and only for ordinary coupons." },
      ],
    },
    {
      id: "sc-lost-reply",
      prompt: "A customer presses 'buy', the order goes through, but the reply gets lost. The app sends the same request again. What happens?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "shop_impl.h", pattern: "if \\(lines\\.empty\\(\\)\\) return refuseCheckout\\(cart::Status::EmptyCart\\);" },
        { file: "shop_impl.h", pattern: "carts_\\.clear\\(customer\\);\\s*coupons_\\.clear\\(customer\\);" },
      ],
      options: [
        { grade: "strong", text: "It says `EmptyCart`, so a sale looks like a failure. I'd send a key with each checkout and return the first result for it.", detail: "The first call emptied the cart, so the second one finds nothing and answers `EmptyCart`. Nobody pays twice, but the customer thinks that nothing was bought. And it is only luck: if they add something on another device before the retry arrives, the retry buys that as well. The app should create a key when the customer presses the button and send it with every attempt. We store the key with the order, in the same step, and a known key gets the stored result back: same id, same total.", why: "Predicts the exact answer, shows why the protection is accidental, and fixes it with a key stored with the order." },
        { grade: "ok", text: "The second call finds an empty cart and is refused, so at least the customer isn't charged twice for the same things.", why: "Correct about today's code. It stops before the customer's view: they see an error for an order that exists." },
        { grade: "weak", text: "They'd get two orders, so I'd refuse a second checkout by the same customer within the next ten seconds.", why: "There is no second order, as the cart is empty. And a time limit also blocks real purchases and misses late retries." },
        { grade: "weak", text: "I'd turn off retries in the app for this request, and then the customer can press the button again if needed.", why: "The customer then is the retry, and runs into the same unexplained error." },
      ],
    },
    {
      id: "sc-lock-order",
      prompt: "Suppose each product gets its own lock. How can two checkouts block each other for ever, and what prevents it?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "basket.h", pattern: "using Lines = std::map<std::string, int>;" },
        { file: "shop_impl.h", pattern: "if \\(!inventory_\\.canTake\\(lines\\)\\)[\\s\\S]*inventory_\\.take\\(lines\\);" },
      ],
      options: [
        { grade: "strong", text: "One holds the lamp and waits for the rug, the other the reverse. Lock in sku order, and keep all locks until stock is taken.", detail: "Each customer holds what the other one needs, so neither goes on. If everybody takes the locks in the same order, that circle cannot form. Our cart lines are in a `std::map`, which is sorted by sku, so a loop over them already gives that order; I would write it down, because a change to an unordered map would remove it without a warning. All locks have to be held from `canTake` to the end of `take`, or the lamp is sold twice again. If I am not sure that one lock for the whole stock is too slow, I would keep the one lock.", why: "Describes the circle, finds the order the code already has, and keeps check and take together." },
        { grade: "ok", text: "That's a deadlock. I'd use `std::scoped_lock`, which takes several mutexes at once without running into one.", why: "Right tool for a number of locks known at compile time. A cart has any number of lines, so an order is still needed." },
        { grade: "weak", text: "I'd lock one product at a time: check it, take it, unlock it, and then go on to the next line of the cart.", why: "No deadlock, but if the third line is sold out, the first two are already taken, and checkout is no longer all or nothing." },
        { grade: "weak", text: "I'd give up after a timeout of a second and start again, as the other checkout has probably finished by then.", why: "It may end the standstill, but both can time out and collide again. It treats the symptom, and customers wait a second." },
      ],
    },
    {
      id: "sc-three-for-two",
      prompt: "New offer: buy three of one product, pay for two. What do you add, and what do you have to change?",
      dimension: "extensibility",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "basket.h", pattern: "struct Basket \\{\\s*std::map<std::string, cart::Money> lineTotals;\\s*cart::Money subtotal = 0;\\s*\\};" },
        { file: "discounts.h", pattern: "new kind of coupon is a new Discount subclass plus one row here" },
      ],
      options: [
        { grade: "strong", text: "One new `Discount` class and one row in the table. But `Basket` has only line totals, so it must carry units as well.", detail: "The new class gives one unit free for every three: units / 3 times the unit price, and never more than is left to pay. The table of builders gets one row and the enum one value. The pricing loop, the minimum spend and the stacking do not change. The honest part: a discount sees the `Basket`, and that has a total per line but no number of units, so the offer cannot be calculated from it. I would add the units to `Basket` and fill them in `Pricer::price`; the existing discounts ignore them.", why: "Uses the seam that exists, and noticed by reading the data that it is missing something, with a small fix." },
        { grade: "ok", text: "A new subclass of `Discount` and one more entry in the table of builders. The pricing loop doesn't change.", why: "That is the intended seam. But with this `Basket`, the new class cannot find out how many units there are." },
        { grade: "weak", text: "I'd handle it in `addToCart`: each third unit of that product is added to the cart with a price of zero.", why: "Units have no price of their own in the cart, and removing one unit would have to undo the gift." },
        { grade: "weak", text: "A coupon of 33 % off that product gives the same result, so nothing needs to be added for this offer.", why: "Right for exactly three units. With four, the customer should pay for three, which is 25 % off." },
      ],
    },
    {
      id: "sc-once-each",
      prompt: "A coupon should work only once per customer. Is that one more Decorator, like the minimum spend?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "discounts.h", pattern: "class MinimumSpend : public Discount" },
        { file: "discounts.h", pattern: "virtual cart::Money reduction\\(const Basket& basket, cart::Money running\\) const = 0;" },
        { file: "order_ledger.h", pattern: "struct Order \\{\\s*std::string customer;\\s*Lines lines;\\s*cart::Money total = 0;\\s*\\};" },
      ],
      options: [
        { grade: "strong", text: "No: a discount sees the basket, not the customer or the past. Used coupons are recorded at checkout, and I ask about cancels.", detail: "`MinimumSpend` fits as a Decorator because its answer follows from the basket alone. 'Already used' depends on who is asking and on earlier orders, and putting that into a discount would turn pure arithmetic into a lookup. I would have `CouponBook` remember customer and code when a checkout succeeds, and leave out used coupons when it lists what is attached. My question to you: if the order is cancelled, may the coupon be used again? If so, the order has to store which coupons it used, and today it stores only the total.", why: "Explains why one rule fits and the other doesn't, keeps pricing pure, and the question exposes missing data." },
        { grade: "ok", text: "I'd check it in `applyCoupon` and refuse a code which this customer has already used for an earlier order.", why: "A clear place with a clear message. But a code can be attached on two devices before either of them pays." },
        { grade: "weak", text: "Yes: a `OncePerCustomer` decorator with a set of names, which returns 0 when the customer is in the set.", why: "`reduction` doesn't get the customer, and it also runs each time a total is shown, so it can't tell a look from a purchase." },
        { grade: "weak", text: "I'd create a separate code for every customer and delete it after use, so the rule isn't needed at all.", why: "Personal codes do exist, but nothing here ties a code to a person, and millions of entries replace one rule." },
      ],
    },
    {
      id: "sc-price-tests",
      prompt: "How do you convince me that stacked coupons never produce a wrong total?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "discounts.h", pattern: "return std::min\\(amount_, running\\);" },
        { file: "discounts.h", pattern: "return std::min\\(line->second \\* percent_ / 100, running\\);" },
      ],
      options: [
        { grade: "strong", text: "A few carts worked out by hand, both orders included, then random carts that check the total stays between 0 and the subtotal.", detail: "By hand first: 10 % and 5 euros on 100 euros, attached in both orders, 85 and 85.50. Then the edges: 10 euros off a cart of 7 gives 0 and not minus 3; 15 % of 0.99 takes 14 cents, as it rounds down; and a minimum of 50 with exactly 50 in the cart. After that, random carts with random coupons and two rules that must always hold: the total is between 0 and the subtotal, and the checkout charges exactly the total shown before. The rules find cases I did not think of, and the examples make sure that the rules are not all satisfied by 'always 0'.", why: "Combines examples, edges and invariants, and knows why neither kind is enough alone." },
        { grade: "ok", text: "One test for each kind of coupon and one that combines all three, with the expected totals worked out by hand.", why: "A fair start. It does not cover the order of the coupons, amounts larger than the cart, or rounding." },
        { grade: "weak", text: "I'd compare the result with a second version of the same calculation that I write directly in the test.", why: "Written by the same person from the same understanding, it repeats the same mistakes." },
      ],
    },
    {
      id: "sc-free-orders",
      prompt: "Finance finds orders with a total of zero, all with several coupons. Product says: 'Go back to one coupon per cart.' What do you do?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "pricer.h", pattern: "cart::Money running = basket\\.subtotal;" },
        { file: "order_ledger.h", pattern: "struct Order \\{\\s*std::string customer;\\s*Lines lines;\\s*cart::Money total = 0;\\s*\\};" },
      ],
      options: [
        { grade: "strong", text: "First stop the loss: make the worst codes ordinary. Then propose a limit on the total discount, which keeps stacking.", detail: "The system does what was agreed, and the result still is not what anybody wanted, so I would not argue about the contract. Today: find the codes behind these orders and make them ordinary coupons, which cannot be combined. A code cannot be changed once it is registered, so that needs a small release. Finding the codes is harder than it should be, because an order keeps its total and not the coupons it used, and I would fix this gap in any case. For the longer term I would offer a choice: one coupon per cart is simple but ends the offers that work, and a limit, such as at most 40 % off a cart, is one rule after the pricing loop. Finance should pick the limit. I would also ask who checks new coupons before they go live.", why: "Acts at once, is open about the missing data, gives a real choice with its cost, and asks why nobody noticed." },
        { grade: "ok", text: "I'd suggest a limit on the discount per cart instead, since stacking itself isn't the problem, only the extreme cases.", why: "Probably the best end state, but the loss goes on until it ships, and it is a guess until somebody knows which codes did it." },
        { grade: "weak", text: "I'd switch it back to one coupon per cart today, as product asked for it and it ends the problem right away.", why: "It ends the loss, but it also ends every offer that depends on stacking, and nobody was told about that." },
        { grade: "red-flag", text: "The totals are right according to the spec, so finance should talk to whoever created those coupons.", why: "True and no help. The company is losing money through a system that you know best." },
      ],
    },
  ],
};
