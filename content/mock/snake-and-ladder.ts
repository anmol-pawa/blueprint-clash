import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "snake-and-ladder",
  questions: [
    {
      id: "sl-dice",
      prompt: "Why is the dice handed to the game instead of being created inside it, and what does that cost you?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "std::unique_ptr<snl::Dice> dice_;" },
        { file: "game_impl.h", pattern: "turn\\.roll = dice_->roll\\(\\);" },
      ],
      options: [
        { grade: "strong", text: "So that tests can script the rolls and any game can be replayed. It costs one interface and one argument.", detail: "The dice is the only source of randomness, so handing it in makes the whole game deterministic: a test scripts 6, 6, 6 to reach the forfeit rule on purpose, and a bug report is just a list of rolls. The cost is one small interface and one constructor argument. It also means the game trusts the dice it is given, so in a real service the server has to own the dice, never the client.", why: "Ties the injection to what it makes possible, states the price, and sees who should own the dice." },
        { grade: "ok", text: "It is dependency injection, which reduces coupling between the classes and is generally a good practice in object-oriented design.", why: "True, but generic. The interviewer wants to hear what it buys in this game." },
        { grade: "weak", text: "It avoids calling `rand()` in several places. With a fixed seed inside the game, the tests would work just as well.", why: "A fixed seed repeats one game, but you cannot ask it for three sixes in a row, and a library change breaks the tests." },
      ],
    },
    {
      id: "sl-board-alone",
      prompt: "`Board` knows nothing about players, dice or turns. What does that separation buy you here, and what is left in the game class?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "board.h", pattern: "int endOf\\(int square\\) const" },
        { file: "game_impl.h", pattern: "Board board_;[\\s\\S]*std::unique_ptr<OvershootPolicy> overshoot_;[\\s\\S]*TurnOrder turns_;" },
      ],
      options: [
        { grade: "strong", text: "The board never changes after setup, so it's easy to test. The game keeps the positions, the winner and the order of steps.", detail: "The board answers one question, where a piece that stops on a square ends up, and it never changes after construction. So I can test it with no players, and one board could serve many games. The rotation is in `TurnOrder` and the overshoot rule in its policy. What stays in the game is the state that belongs to one match, the positions and the winner, plus the sequence roll, land, jump, next. The two rule changes landed in the policy and the turn order, not in the board.", why: "Points at the immutable part, says exactly what the coordinator still owns, and checks the split against the changes." },
        { grade: "ok", text: "Each class has a single responsibility, so the code is easier to read and each part can be tested on its own without the others.", why: "Correct in general, but it could be said of any split; it does not say what changes and what does not." },
        { grade: "weak", text: "I modelled the nouns from the problem statement: a board, a player, a dice, a snake and a ladder each become a class of their own.", why: "Nouns are a starting point. A snake and a ladder have no behaviour of their own here; both are just a link." },
        { grade: "weak", text: "It keeps the files short. The game class still has all of the rules, including the snakes and ladders.", why: "The jumps are in the board and the rotation in the turn order, so this does not describe the design." },
      ],
    },
    {
      id: "sl-chained",
      prompt: "The brief doesn't say what happens when a ladder ends on a snake's head. What did you do in the interview, and why?",
      dimension: "communication",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "board.h", pattern: "if \\(isFrom\\[link\\.to\\]\\) return false;" },
        { file: "game.cpp", pattern: "!Board::acceptsLinks\\(size, links\\)\\) return nullptr;" },
      ],
      options: [
        { grade: "strong", text: "I asked, and named the danger: chained links can loop forever. We agreed to refuse such boards at setup.", detail: "I raised it while clarifying, because it changes the contract: if jumps chain, one stop can trigger several, and a ladder and a snake that lead to each other would loop forever. I offered two options, refuse chains at setup or follow them and refuse only loops, and recommended refusing: it is simple to explain and the game can then assume at most one jump per turn. The cost is that some harmless boards are refused as well.", why: "Raises the gap early, brings options with a recommendation, and states what the choice gives up." },
        { grade: "ok", text: "I assumed that only one jump is applied per turn, wrote that down in a comment, and carried on with the rest of the game.", why: "Stating an assumption is good, but this one was cheap to ask about and changes what users see." },
        { grade: "weak", text: "I follow the links in a `while` loop until the piece reaches a square with no link, because that seemed the most natural reading.", why: "A silent decision, and it hangs on a board where two links form a loop." },
        { grade: "red-flag", text: "The brief didn't mention it, so I left it out. If it matters, it should have been in the requirements.", why: "Finding gaps in the brief is part of what this round grades." },
      ],
    },
    {
      id: "sl-new-overshoot",
      prompt: "New house rule: roll past the last square and you go back to square 1. What do you write, and which existing lines change?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "overshoot.h", pattern: "virtual int landing\\(int from, int roll, int boardSize\\) const = 0;" },
        { file: "game.cpp", pattern: "if \\(rules\\.bounceBack\\) \\{" },
      ],
      options: [
        { grade: "strong", text: "One new policy class. The factory and `Rules` change too: with three choices, the `bool` should become an enum.", detail: "A `RestartPolicy` whose `landing` returns 1 when the roll goes past the end. `GameImpl` does not change, because it only asks where the piece lands. The factory does, and so does `Rules`: `bounceBack` is a `bool`, and a second `bool` would allow both rules at once, which means nothing, so I would turn it into an enum with three values. I would also ask whether a ladder that starts on square 1 applies on the return; as written it would, since every landing goes through the board.", why: "Uses the seam, is honest about the factory and the flag, and spots an interaction with the links." },
        { grade: "ok", text: "A new subclass of the overshoot policy that returns 1 when the roll goes past the end. No existing code needs to change.", why: "Right seam, but something has to choose the new policy, and today that is a `bool` with only two values." },
        { grade: "weak", text: "In `move` I compare the target with the board size and set the position to 1, next to the code that handles the jumps.", why: "It goes around the policy that already owns this decision, so the rule would live in two places." },
      ],
    },
    {
      id: "sl-sixes",
      prompt: "A player has rolled two sixes in a row, keeps the turn, and then resigns. What must happen to the count of sixes, and how does your design ensure it?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "turn_order.h", pattern: "void passOn\\(\\) \\{\\s*sixes_ = 0;" },
        { file: "turn_order.h", pattern: "if \\(player == current_\\) passOn\\(\\);" },
      ],
      options: [
        { grade: "strong", text: "It resets, because the run belongs to the turn. The one function that passes the turn also clears the count.", detail: "The run of sixes belongs to the current turn, so it must end when the turn moves, whatever the reason. `TurnOrder` owns both the rotation and the count, and `passOn` is the only place that moves the turn; it clears the count first. A normal roll, a forfeit and a resignation all go through it, so none of them can forget. If the count were in the game class, `resign` would have to remember to reset it, and the next player's first six would count as the third.", why: "Names the invariant, shows the single place that enforces it, and the exact bug that would follow otherwise." },
        { grade: "ok", text: "It must go back to zero, so `resign` sets the counter to zero before it moves on to the next active player.", why: "Right result, but the reset is repeated for each way a turn can end, and the next one added may forget it." },
        { grade: "weak", text: "I keep a counter for each player, so the one who resigned takes their count with them and the others are not affected.", why: "It avoids this bug but keeps extra state that must still be cleared at the end of every ordinary turn." },
        { grade: "weak", text: "Nothing special. The next player's roll sets the count again if it isn't a six, so it sorts itself out.", why: "And if it is a six, that player loses their move on their first roll." },
      ],
    },
    {
      id: "sl-two-dice",
      prompt: "Someone plugs in a dice that returns the sum of two, so 2 to 12. The interface still fits. What in your code quietly stops being right?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "game.cpp", pattern: "constexpr int kMinBoardForBounce = 6;" },
        { file: "overshoot.h", pattern: "2 \\* boardSize - target" },
        { file: "turn_order.h", pattern: "static constexpr int kSix = 6;" },
      ],
      options: [
        { grade: "strong", text: "Two constants assume one die: the smallest board for a bounce, and six as the roll that earns another turn.", detail: "The range of the dice is hidden in two constants. `kMinBoardForBounce` is 6 because a bounce of a six from the last-but-one square must stay on the board; with a 12 that needs a board of at least 12, and on a smaller one the piece could land at or below zero and index out of range. And `kSix` would reward a total of six, when players probably mean a double, which a sum cannot even express. I would add the highest roll to the dice interface, derive the minimum from it, and ask what earns another turn.", why: "Finds both hidden assumptions, the memory-safety consequence of one, and what the interface fails to express." },
        { grade: "ok", text: "The rule about sixes: with two dice, a total of six is no longer special, so I would have to ask what replaces it.", why: "One of the two. The bounce limit is the one that can take a piece off the board." },
        { grade: "weak", text: "Nothing. The game depends only on the `Dice` interface, so by the Liskov principle any dice can be substituted safely.", why: "The signature matches, but the code relies on a range of 1 to 6 that the new dice does not respect." },
        { grade: "weak", text: "Only the odds: games would be shorter, because each player moves about twice as far on every turn.", why: "True about the pace of the game, but it misses the assumptions in the code." },
      ],
    },
    {
      id: "sl-service",
      prompt: "You run this online for millions of games. Two devices of the same player both send \"roll\" for one turn. How do you design for that?",
      dimension: "design",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "snl::Turn takeTurn\\(\\) override" },
        { file: "game_impl.h", pattern: "\\+\\+turnsTaken_;" },
      ],
      options: [
        { grade: "strong", text: "One owner per game, and each command names the turn it is for, so a second roll gets the first one's result.", detail: "`takeTurn` has no arguments, so a repeated call plays the next player's turn; at the service edge the command must say which turn it is for. Each game has one owner at a time, found by hashing the game id, that applies commands one by one: if the turn number is current, the server rolls, appends the roll to the log and replies; if it was already played, it returns the stored result. The engine is deterministic given its rolls, so the log is the state and a new owner rebuilds the game by replaying it. The log needs a fencing check, so that an old owner cannot still append.", why: "Sees why the current call is unsafe to repeat, serialises per game, and covers recovery and the stale owner." },
        { grade: "ok", text: "A lock on the game id in a shared cache, so that only one of the two requests can roll the dice at any given time.", why: "It serialises them, but the second request still runs after the first and plays the next turn." },
        { grade: "weak", text: "The app disables the button after a tap, and the server ignores a request that comes within a second of the last one.", why: "Two devices do not share a button, and a time window drops quick honest moves and lets slow repeats through." },
        { grade: "red-flag", text: "The client rolls and sends the number with its turn, so a repeated message carries the same value and does no harm.", why: "The client can then choose its own rolls, and the repeated move is still applied twice." },
      ],
    },
  ],
};
