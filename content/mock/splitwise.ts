import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "splitwise",
  questions: [
    {
      id: "sw-odd-cent",
      prompt: "Three people split a bill of 100 cents equally. What does your code do with the odd cent, and which invariant does that protect?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "split_rules.h", pattern: "const long long leftover = cents % count;" },
        { file: "split_rules.h", pattern: "for \\(long long i = 0; i < leftover; \\+\\+i\\) \\+\\+portions" },
      ],
      options: [
        { grade: "strong", text: "34, 33, 33: the remainder goes one cent each to the first names, so the portions always add up to the bill.", detail: "Integer division gives 33 each with 1 left over, and the leftover cents go one each to the first names listed: 34, 33, 33. The invariant is that the portions add up to the bill exactly, which is what makes all balances sum to zero. The rule is also deterministic, so a retry or a second device computes the same split. The cost is a tiny bias towards whoever is listed first; rotating it would need state.", why: "Gives the numbers, states the invariant (portions sum to the bill) and why a deterministic rule matters." },
        { grade: "ok", text: "One person pays an extra cent. Somebody has to, and it is too small an amount for anyone in the group to notice.", why: "The behaviour is right, but the reason is not size: it is that the totals must reconcile exactly." },
        { grade: "weak", text: "Each owes 33.33, stored as a double, and I round to two decimals only when the amount is shown on the screen.", why: "The stored portions no longer add up to the bill, and the error grows with every expense." },
        { grade: "red-flag", text: "Each owes 33 and the missing cent is dropped, because a cent isn't worth handling in the code.", why: "Money disappears: the payer is never repaid in full and the ledger cannot be reconciled." },
      ],
    },
    {
      id: "sw-check-first",
      prompt: "An expense names four people and the last one is not in the group. How do you make sure the first three are not charged?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "ledger_impl.h", pattern: "if \\(verdict != split::Status::Ok\\) return verdict;[\\s\\S]*rule->apportion\\([\\s\\S]*book_\\.owe\\(" },
      ],
      options: [
        { grade: "strong", text: "Every check and the split itself run before the first write to the book, so a refusal has nothing to undo.", detail: "The facade checks the amount, the list, the members and the duplicates, then asks the split rule for all portions, and only then writes to the debt book. Everything that can refuse the request has finished before the first write, so a refused expense changes nothing. The writes that remain are simple map additions; if they went to a database, the same block would become one transaction.", why: "Validate-then-commit, including the split rule that can also refuse, and it knows where a transaction would go." },
        { grade: "ok", text: "I look up each name before charging that person, so an unknown member is never charged and the caller gets an error status.", why: "The stranger is safe, but checking inside the write loop still charges the three listed before them." },
        { grade: "weak", text: "If a name turns out to be unknown halfway through, I subtract the amounts I had already added for the earlier people.", why: "Hand-written rollback is easy to get wrong and unnecessary when the checks can run first." },
        { grade: "red-flag", text: "The app only offers names from the group, so the ledger will never receive an unknown one.", why: "Trusting the client to protect a money invariant; a stale screen or a second client breaks it." },
      ],
    },
    {
      id: "sw-payment",
      prompt: "Bob owes Ann 20 euros and pays her 25. What does your debt book store, and why did you model a payment that way?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "debt_book.h", pattern: "void pay\\([^)]*\\) \\{ owe\\(to, from, cents\\); \\}" },
        { file: "debt_book.h", pattern: "std::max\\(0LL, directed\\(from, to\\) - directed\\(to, from\\)\\)" },
      ],
      options: [
        { grade: "strong", text: "A debt of 25 from Ann to Bob. Netting the two directions gives Ann owes Bob 5, with no special case.", detail: "A payment from Bob to Ann is recorded as Ann owing Bob the same amount. The book now holds 20 one way and 25 the other, and the net is derived: Ann owes Bob 5. Partial, exact and over-payment all go through one line with no branch, and nothing already recorded is edited. The book keeps one running total per direction, so for a full audit trail I would keep the events themselves as well.", why: "One rule covers every case, the net is derived rather than stored, and it is honest about what history is kept." },
        { grade: "ok", text: "It subtracts the payment from Bob's debt; if the result is negative, it deletes the entry and adds one the other way round.", why: "It can be made correct, but the sign flip is a special case that has to be written and tested." },
        { grade: "weak", text: "It stores zero. The debt is cleared and the extra 5 euros are something the two of them can sort out between themselves.", why: "Real money moved and the ledger lost track of part of it." },
        { grade: "red-flag", text: "It rejects the payment, because nobody can pay more than they owe.", why: "People do round up. Refusing to record a payment that has happened makes the books wrong, and the agreed contract allows it." },
      ],
    },
    {
      id: "sw-shares",
      prompt: "Product wants a new split: two shares for an adult, one for a child. What do you add, and what do you have to edit?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "split_rules.h", pattern: "class PercentSplit : public SplitRule" },
        { file: "split_rules.h", pattern: "rules_\\[split::SplitKind::Percent\\] = std::make_unique<PercentSplit>\\(\\);" },
      ],
      options: [
        { grade: "strong", text: "A `SharesSplit` class, plus one enum value and one registry line; the leftover cents reuse the percent rule's method.", detail: "One new class behind `apportion`, one new `SplitKind` value and one line in the registry. The arithmetic is the percent rule with the total number of shares as the denominator instead of 10000, so I would lift the largest-remainder helper out of `PercentSplit` and let both use it. The facade, the debt book and the simplifier do not change. So it is one class and two small edits, not zero edits.", why: "Lands the change in the right place, spots the shared rounding rule, and is honest about the lines that do change." },
        { grade: "ok", text: "A new class that implements the split interface. The design is open for extension, so no existing file has to change at all.", why: "Right seam, but the enum and the registry do change. Overclaiming Open/Closed invites a follow-up." },
        { grade: "weak", text: "I add a `case` for shares next to the other kinds in `addExpenseWith`, because that is where the kind of split is already known.", why: "Puts a rounding rule in the facade, which would then grow with every new kind." },
        { grade: "weak", text: "The client can convert shares to percentages first, so the ledger needs nothing new.", why: "Tempting, but 1 of 3 shares is not a whole number of basis points, so the split is slightly wrong and every client repeats it." },
      ],
    },
    {
      id: "sw-stranger",
      prompt: "A user reports a bug: \"Simplify tells me to pay Dan, but I never shared a bill with Dan.\" What do you reply?",
      dimension: "communication",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "ledger_impl.h", pattern: "balances\\[name\\] = book_\\.balance\\(name\\);[\\s\\S]*return simplifier_\\.plan\\(balances\\);" },
        { file: "debt_simplifier.h", pattern: "std::vector<split::Transfer> plan\\(const std::map<std::string, long long>& balances\\) const" },
      ],
      options: [
        { grade: "strong", text: "It's expected: the plan uses net balances, not pairs. I'd show both views and let the group choose.", detail: "It is working as specified: simplifying looks only at each person's net balance, so it may route your payment to someone you never shared a bill with, and everybody still ends at zero. But the user's surprise is real feedback. I would keep the pairwise view as the default, label the simplified plan as a suggestion, and ask product whether plans may only use people who already share a debt, which can mean more payments.", why: "Explains the behaviour in plain words, treats the confusion as a product question and names the cost of the alternative." },
        { grade: "ok", text: "It's by design. The greedy algorithm matches the largest debtor with the largest creditor until every balance is zero.", why: "Accurate, but it answers with the algorithm and leaves the user's actual problem where it was." },
        { grade: "weak", text: "Good catch, I'll filter out transfers between people who have never shared a bill and ship that today.", why: "Dropping transfers leaves balances unsettled. The change needs a different plan, and a product decision first." },
        { grade: "red-flag", text: "The user has misunderstood the feature, so I would close the ticket as not a bug.", why: "Dismisses the user and misses that the screen does not explain itself." },
      ],
    },
    {
      id: "sw-property",
      prompt: "Beyond a few worked examples, what would you test to be confident that this ledger never loses money?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "debt_book.h", pattern: "long long balance\\(const std::string& member\\) const" },
        { file: "split_rules.h", pattern: "if \\(total != cents\\) return false;" },
      ],
      options: [
        { grade: "strong", text: "Run random expenses and payments, and after each one assert that all balances add up to exactly zero.", detail: "A property test: generate random valid and invalid operations from a fixed seed, and after each one assert that all balances sum to exactly zero, that a refused operation changed no balance, and that the simplified plan, if paid, brings everyone to zero. I would add a direct test per split rule that the portions sum to the bill. Integer cents are what allow exact equality here. The property does not say who was charged, so the worked examples stay.", why: "Tests the invariant over many sequences, includes refusals, and knows what the property cannot catch." },
        { grade: "ok", text: "More examples: 100 split by 3, by 6 and by 7, a one-cent bill, the maximum amount, and a payer who isn't a participant.", why: "Good edge cases worth having, but each checks one state, not the invariant across long sequences." },
        { grade: "weak", text: "I would check that every balance is within a cent of the expected value, to allow for rounding in the split.", why: "A tolerance hides exactly the lost cent this test exists to find." },
        { grade: "weak", text: "Aim for 100% line coverage of the ledger, the split rules and the debt simplifier.", why: "Coverage shows that lines ran, not that money was conserved." },
      ],
    },
    {
      id: "sw-retry",
      prompt: "This becomes a service. A phone sends an expense, loses its connection and sends it again. How do you avoid charging the group twice, at scale?",
      dimension: "design",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "debt_book.h", pattern: "debts_\\[\\{debtor, creditor\\}\\] \\+= cents;" },
      ],
      options: [
        { grade: "strong", text: "The client creates the expense id; the group's shard stores id and debts in one transaction and replays the old reply.", detail: "Adding to a debt is not idempotent, so the request must carry an identity: the client creates an expense id before the first attempt and reuses it on every retry. I would shard by group, so the id check, the event and the balance update commit in one local transaction with a unique constraint on group and expense id. A repeat returns the first result; the same id with a different body is an error. Views across groups are updated asynchronously and labelled as such.", why: "Puts the identity on the client, makes the check atomic with the write, and picks a partition key that keeps it local." },
        { grade: "ok", text: "The server gives each request a unique id and stores the ids it has already processed in a shared cache for one day.", why: "Deduplication is the right idea, but a server-made id differs on each retry, and a cache is not atomic with the write." },
        { grade: "weak", text: "If the same payer, amount and participants arrive again within a minute, treat the second request as a duplicate and ignore it.", why: "Two equal rounds of coffee are a real pair of expenses, and a retry after the window is still charged twice." },
        { grade: "red-flag", text: "Put a message queue with exactly-once delivery in front of the ledger, so duplicates can't reach it.", why: "The duplicate is created before the queue, by the client, so both copies are distinct messages to it." },
      ],
    },
  ],
};
