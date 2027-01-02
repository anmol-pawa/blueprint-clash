import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "card-game",
  questions: [
    {
      id: "cg-two-aces",
      prompt: "A player holds two aces and an eight, and draws a king. What does your code show before and after, and why?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "scorer.h", pattern: "if \\(hasAce && sum \\+ kAceBonus <= kBlackjackTarget\\) return Score\\{sum \\+ kAceBonus, true\\};" },
        { file: "scorer.h", pattern: "sum \\+= card\\.rank >= cards::kJack \\? kFacePoints : card\\.rank;" },
      ],
      options: [
        { grade: "strong", text: "20 both times. All aces count 1, and at most one of them gets 10 more if that fits.", detail: "The scorer adds every ace as 1 and remembers that there is one. Then it adds 10 once, if the total stays at 21 or below. Before the king that is 10 + 10 = 20, a soft hand. With the king the sum is 20, and ten more would be 30, so it stays 20, now a hard one. Two aces can never both count 11, since that alone is 22. This is why a yes or no is enough, and we need neither a loop over all combinations nor a count of the aces. The total is calculated from the cards each time and never stored, so an ace can change its value without anybody updating it.", why: "Both numbers are right, and it explains why one flag is enough for any number of aces." },
        { grade: "ok", text: "It's 20 before. After the king an ace changes from 11 to 1, so the hand is still 20 and not a bust.", why: "Both totals are right. It doesn't say how the code deals with several aces, which was the reason to ask." },
        { grade: "weak", text: "20 and then 30, so the player is bust, because an ace which has been counted as 11 stays that way.", why: "An ace is never fixed. The total is worked out again from all cards after each draw." },
        { grade: "weak", text: "I'd try both values for every ace and keep the best total that isn't above 21, so it's always right.", why: "A correct method, and good for a test. But it gives no numbers, and it does too much work for a simple fact." },
      ],
    },
    {
      id: "cg-empty-deck",
      prompt: "The deck has just enough cards for the first deal. A player with 12 wants another card. What happens, and is it a good answer?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "round_game.h", pattern: "if \\(table\\(\\)\\.shoe\\(\\)\\.empty\\(\\)\\) return cards::Status::DeckEmpty;" },
        { file: "round_game.h", pattern: "while \\(dealerDraws\\(table\\(\\)\\.dealer\\(\\)\\) && !table\\(\\)\\.shoe\\(\\)\\.empty\\(\\)\\)" },
        { file: "setup.h", pattern: "return deck\\.size\\(\\) >= opening \\* \\(players\\.size\\(\\) \\+ 1\\);" },
      ],
      options: [
        { grade: "strong", text: "`DeckEmpty`, and it's still their turn, so they can stand. The dealer stops too, even with 5. I'd ask for more cards at setup.", detail: "The refusal changes nothing, so the player can still stand and the round ends normally. That is important: if the turn passed or the phase changed, the table could hang. The dealer then needs cards too, finds none and stands with what is there, which may be 5. It is in the contract and the code is safe, but nobody would call that a fair game. Real tables avoid it: they never start a round with too few cards. So I would raise the minimum at setup from 'enough for the deal' to 'enough for the whole round', or let the caller reshuffle between rounds. Drawing from a new deck in the middle of a round would break the replay, which depends on one fixed order.", why: "Follows the case to its odd end, and fixes it at the start of the round and not in the middle." },
        { grade: "ok", text: "They get `DeckEmpty` and keep the turn. They can only stand, and after that the round ends in the normal way.", why: "Correct for the player. It stops before the dealer, who then has to stand on a hand that's far too low." },
        { grade: "weak", text: "The round is over at once, and all players who aren't bust get a push, as nobody can draw any more.", why: "That could be a house rule, but it isn't this contract. The turn stays, and hands are compared as usual." },
        { grade: "weak", text: "The game shuffles a new deck and goes on, so the player doesn't even notice that the cards ran out.", why: "The game doesn't shuffle at all: the order comes from the caller, so that a round can be replayed." },
      ],
    },
    {
      id: "cg-three-to-two",
      prompt: "Now there is money: a natural pays 3 to 2, other wins pay 1 to 1. Can the cashier work that out from your interface?",
      dimension: "extensibility",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "blackjack.h", pattern: "if \\(isNatural\\(player\\)\\) return dealerNatural \\? cards::Result::Push : cards::Result::Win;" },
        { file: "blackjack.h", pattern: "private:\\s*bool isNatural\\(const Hand& hand\\) const" },
      ],
      options: [
        { grade: "strong", text: "Not directly: both are `Win`. I'd have the game say how it was won, and keep bets elsewhere.", detail: "`settle` knows that the hand is a natural, and then returns a plain `Win`. The cashier could ask for the hand, see two cards and 21, and decide again. But that copies a rule out of the game, and it is wrong for Showdown, which has no naturals. I would add a new query that returns the result with its reason, such as natural, five cards or higher total, and leave `result` as it is for existing callers. A payout table then turns the reason into a factor, and bets stay outside the engine. I would also ask how 3 to 2 is rounded on an odd bet, because half a cent has to go somewhere.", why: "Sees which information gets lost, and adds the reason without putting money into the rules." },
        { grade: "ok", text: "I'd add a fourth value, `NaturalWin`, to the `Result` enum, and then the cashier can pay more for it.", why: "It keeps the information. But every caller that compares with `Win` now treats the best hand as no win." },
        { grade: "weak", text: "Yes. The cashier can look at the hand, and if it has two cards worth 21, it pays one and a half times.", why: "It works today, but it is a second copy of the rule, in a place that the game's tests don't cover." },
        { grade: "weak", text: "I'd give `Blackjack` a `payout` method with the bets, as it already knows who has won and with what.", why: "Then bets, rounding and currency live in the class for the card rules, and every next game needs them again." },
      ],
    },
    {
      id: "cg-hole-card",
      prompt: "In a casino, the dealer's second card stays face down until the players are done. How do you add this?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "table_game.h", pattern: "std::vector<cards::Card> dealerHand\\(\\) const override \\{ return table_\\.dealer\\(\\)\\.cards\\(\\); \\}" },
        { file: "table_game.h", pattern: "int dealerTotal\\(\\) const override \\{ return scoreOf\\(table_\\.dealer\\(\\)\\)\\.total; \\}" },
      ],
      options: [
        { grade: "strong", text: "Hide it in the queries, not in the deal: during the turns they see one card, and `dealerTotal` must use only that one too.", detail: "The deal, the turns and the result need the real hand, so nothing changes there. What changes is what callers may know. The queries are all in `TableGame`. I would add one function there that returns the visible part of the dealer's hand for the current phase, and use it for both `dealerHand` and `dealerTotal`. The total is the trap: with one open 10 and a total of 16, everybody knows the other card. Whether a game hides a card is a hook or a house rule, and off by default, since Showdown and existing callers expect open cards. It must also be enforced here and not on the screen, because what reaches the client can be read there. And I would ask whether the dealer checks for a natural before the players act.", why: "Chooses the right side of the design, closes the second leak, and knows who else uses the query." },
        { grade: "ok", text: "`dealerHand` returns just the first card as long as the phase is `PlayerTurns`, and later it returns them all.", why: "The right place and the right moment. But `dealerTotal` still gives the hidden card away." },
        { grade: "weak", text: "I'd deal the second card only after the players have finished, and then there's nothing that has to be hidden.", why: "It changes the order of the cards, so each recorded round would end differently. Some places do play this way, as another game." },
        { grade: "weak", text: "That's for the screen: it gets both cards and draws the second one face down until the round has ended.", why: "Anyone who reads the network traffic sees the card. For a game with money, that is a serious hole." },
      ],
    },
    {
      id: "cg-const-hooks",
      prompt: "Other teams will write games on your skeleton. What stops a game's `canAct` from quietly drawing a card?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "round_game.h", pattern: "virtual bool canAct\\(const Hand& hand\\) const = 0;" },
        { file: "table_game.h", pattern: "protected:[\\s\\S]*Table& table\\(\\) \\{ return table_; \\}" },
        { file: "round_game.h", pattern: "cards::Status hit\\(const std::string& player\\) final" },
      ],
      options: [
        { grade: "strong", text: "`const`: the hook is const and `table()` isn't, so it doesn't compile. I'd still make the table private to the skeleton.", detail: "A hook gets a hand by const reference and is itself const. The only way to the cards is `table()`, which is not a const function, so a call from a hook is a compile error. The three steps of the round are `final`, so a game cannot replace them either. But the protection is thin. `table()` is protected, so a game can use it in any other function that is not const, and somebody could add a const version of `table()` for convenience. Since this is for other teams, I would make `table()` and `progress()` private and let only the skeleton use them. Then the four hooks are all that a game has, and that is a contract I can keep stable.", why: "Finds the protection in the types, and is honest that it is half by luck and how to finish it." },
        { grade: "ok", text: "The round's methods are `final`, so a game can only fill in the hooks and can't change the order of the steps.", why: "True, and half of the answer. It protects the order, but it doesn't say why a hook can't reach the cards." },
        { grade: "weak", text: "Code review. The comment says what the hooks are for, and we'd see it if somebody did something strange.", why: "With other teams you won't see every review. The types can say it, and here they already do." },
        { grade: "weak", text: "Nothing, but it would be harmless, as the shoe just gives out the next card and the round goes on.", why: "It doesn't compile. And it would be far from harmless, since `canAct` is called at times nobody expects." },
      ],
    },
    {
      id: "cg-enough-cards",
      prompt: "`Shoe::draw` doesn't check whether there is a card left. In `deal`, nobody checks either. Why is this safe, and when is it not?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "shoe.h", pattern: "// Precondition: !empty\\(\\)\\.\\s*cards::Card draw\\(\\) \\{ return deck_\\[next_\\+\\+\\]; \\}" },
        { file: "service.cpp", pattern: "TableValidator::valid\\(players, deck, kShowdownOpening\\)" },
        { file: "showdown.h", pattern: "std::size_t openingCards\\(\\) const override \\{ return kShowdownOpening; \\}" },
      ],
      options: [
        { grade: "strong", text: "The factory checks the size. But it gets the number of cards by hand, not from the game.", detail: "`makeBlackjack` and `makeShowdown` refuse a deck that is too short, so a game built there always has enough for the deal. Two things make this weaker than it looks. The constructor is public, so a test or another team can build a `Blackjack` with three cards, and `deal` then reads past the end of the vector. And the number exists twice: the factory passes a constant to the validator, and the game's `openingCards` says how many it deals. They agree today because both use the same constant, but a new game can get it wrong, and nothing complains. I would put an assert into `draw`, so that a broken promise is found at once, and let one factory function build the game and take the number from it.", why: "Traces the guarantee to its source, finds where it can break, and makes a mistake loud." },
        { grade: "ok", text: "The factory makes sure that there are enough cards for the deal, so `draw` can rely on it and stay simple.", why: "That is the reason it's safe today. The second half of the question, when it breaks, is still open." },
        { grade: "weak", text: "It's safe, because reading after the end of a vector throws an exception, and we would notice that.", why: "`operator[]` doesn't check anything. It is undefined behaviour; `at()` would throw." },
        { grade: "weak", text: "It isn't safe. I'd have `draw` return an optional, and then every caller has to handle an empty shoe.", why: "Safe, but the deal has no good answer for a missing card. The check at the start is the better place." },
      ],
    },
    {
      id: "cg-settle-table",
      prompt: "How do you choose the tests for `settle`, the function that decides who wins?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "blackjack.h", pattern: "if \\(mine > kBlackjackTarget\\) return cards::Result::Lose;[\\s\\S]*if \\(theirs > kBlackjackTarget\\) return cards::Result::Win;" },
        { file: "blackjack.h", pattern: "if \\(dealerNatural\\) return cards::Result::Lose;" },
      ],
      options: [
        { grade: "strong", text: "A table: bust, natural, 21 with more cards, lower; for the player and the dealer. The cells where two rules meet matter most.", detail: "There are few kinds of hands, so I can write down all pairs: four for the player times four for the dealer, and a fifth row if five-card Charlie is on. Most cells are obvious. The valuable ones are those where two rules want different things: both bust, which the player loses; both natural, a push; a natural against 21 with three cards, a win although the totals are equal. These depend on the order of the checks, and that order is what somebody will change by accident. The deck comes from the caller, so I can set up each cell exactly. For the totals themselves I use random hands and a slow version that tries every value for every ace.", why: "Finds the cases in a systematic way and knows which cells catch the real bugs." },
        { grade: "ok", text: "One test for each rule: a bust, a natural, a dealer bust, a higher total, and a tie that gives a push.", why: "All the rules are there, one by one. The bugs are where two of them apply, like both being bust." },
        { grade: "weak", text: "I'd play thousands of random rounds and check that it never crashes and that there's always a result.", why: "A wrong winner is also a result. And two naturals at once are rare, so random rounds hardly test them." },
      ],
    },
    {
      id: "cg-disputed-round",
      prompt: "A player had 18 against the dealer's 17 and wants the money back: 'The dealer drew another card on 17 and got 21!' Support asks you who is right.",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "blackjack.h", pattern: "return rules_\\.dealerHitsSoft17 && score\\.total == kDealerStandsOn && score\\.soft;" },
        { file: "blackjack.h", pattern: "cards::HouseRules rules_;" },
      ],
      options: [
        { grade: "strong", text: "It depends on a house rule: with it, the dealer draws on ace and six. I'd check that table.", detail: "With the option for soft 17, ace and six is a hand on which the dealer must draw. Without it, the dealer stands and the player wins with 18. So the same cards give two results, and it depends on how that table was set up. Here we have a gap: the game keeps the cards, but no query tells which house rules were on. If the setting is in our configuration history, I can answer today. If not, I would tell support so, and suggest paying this one, as we cannot show that we were right. Then I would store deck, rules and calls for each round, which is enough to replay it exactly. And the rule has to be visible at the table, because a player who reads it before the round does not write to support after it.", why: "Doesn't guess, gives support a way to decide, and repairs both the missing record and the surprise." },
        { grade: "ok", text: "I'd replay the round with the same deck, and if the dealer drew correctly, support can send the proof to the player.", why: "Replay is the right tool. But nobody stores the deck or the house rules yet, so there's nothing to replay." },
        { grade: "weak", text: "The dealer stands on every 17, so that must be a bug. Pay the player, and I'll look for the mistake in the code.", why: "True for the basic game only. This sends a team to look for a bug that may not exist." },
        { grade: "red-flag", text: "The engine has many tests and doesn't make mistakes, so the player is simply wrong. Close the ticket.", why: "The complaint describes exactly what one setting does. An answer without a look at the facts costs trust." },
      ],
    },
  ],
};
