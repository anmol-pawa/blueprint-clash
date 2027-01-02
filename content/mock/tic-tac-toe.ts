import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "tic-tac-toe",
  questions: [
    {
      id: "tt-last-cell",
      prompt: "X fills the last empty cell, and that move also completes a line. What does your game report, and which line of code decides it?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "if \\(rule_\\.completedBy\\(board_, row, col\\)\\) \\{[\\s\\S]*\\} else if \\(board_\\.full\\(\\)\\)" },
      ],
      options: [
        { grade: "strong", text: "A win for X: `play` asks the line rule first, and looks for a full board only in the `else`.", detail: "Both facts are true after this move: there is a line and the board is full. The rules say that a line wins, so the line is checked first and the full board sits in the `else if`. Turned round, the ninth move could never win. It is an easy mistake to miss, because most test games end earlier. I would keep one test that plays all nine cells and wins with the last of them.", why: "Gives the result, the line that decides it, and why tests miss the mistake." },
        { grade: "ok", text: "X wins. A line always counts more than a full board, as a draw means that nobody has a line.", why: "The right rule. The question also asked where the code says so, and the order of two checks is the whole answer." },
        { grade: "weak", text: "It can't be both. If the board is full, then the game is a draw, and a win would have come earlier.", why: "The ninth move can complete a line. This belief is how the bug gets written." },
        { grade: "weak", text: "I'd check both after the move and let the caller see two flags, so the screen decides what to show.", why: "Two flags allow 'won and drawn' at once. The rule belongs in the engine, not on every screen." },
      ],
    },
    {
      id: "tt-undo-win",
      prompt: "X has just won, and then somebody calls `undo`. Whose turn is it, and how does the code know?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "players_\\.advance\\(\\);\\s*return ttt::Status::Ok;" },
        { file: "game_impl.h", pattern: "players_\\.rewind\\(\\);\\s*outcome_ = ttt::Outcome::InProgress;" },
        { file: "move_history.h", pattern: "using Move = std::pair<int, int>;" },
      ],
      options: [
        { grade: "strong", text: "X again. The turn moves on after a winning move too, so `undo` always steps back by one.", detail: "`play` calls `advance` at the end of every accepted move. After a win `nextPlayer` hides the turn and returns '\\0', but inside the turn has moved on. So `undo` is the same for every move: clear the cell, rewind the turn, set the outcome to in progress. That last step is safe because nothing can be played after a win or a draw, so the move taken back is always the one that ended the game. The history stores only the cell. Who played it follows from the turn order, and that stops being true once a rule lets somebody skip a turn or move twice.", why: "Explains why the winning move needs no special case, and what the small history depends on." },
        { grade: "ok", text: "It's X's turn, because the winning move was made by X and `undo` gives that move back to them.", why: "Right answer. It leaves out how the code gets there, and a missed `advance` after a win is a classic bug." },
        { grade: "weak", text: "O, because X moved last. After the undo the other player takes over, as they would have anyway.", why: "The move never happened, so it is still X's to make. O would get two moves in a row." },
        { grade: "weak", text: "I'd refuse an undo once the game is won, since a result that can change again is confusing for players.", why: "A possible product rule, but the contract allows it, and a slip on the last move is when people want an undo." },
      ],
    },
    {
      id: "tt-overline",
      prompt: "On a 15x15 board with five to win, X has three stones, a gap, and two more, and fills the gap. Is that a win? And if the customer says no?",
      dimension: "extensibility",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "line_rule.h", pattern: "if \\(run >= length_\\) return true;" },
        { file: "game_config.h", pattern: "int winLength_ = kClassicSize;" },
      ],
      options: [
        { grade: "strong", text: "Yes, six counts, as the rule asks for 'at least five'. For 'exactly five' I'd add a flag to the config and the line rule.", detail: "`completedBy` counts the stones on both sides of the new one and compares with `>=`, so six wins. In gomoku both versions exist: in the free one six wins, in the standard one only exactly five does. So it is a setting, and I would put it next to the winning length in `GameConfig` and compare with `==` when it is on. All four directions must still be looked at, because the same stone may make six in one and five in another. I would not build a class hierarchy for one comparison. If rules come that treat the two players differently, as renju does, then the rule becomes an interface.", why: "Reads the comparison correctly, and keeps the change as small as the request." },
        { grade: "ok", text: "Yes, it's a win. If they want exactly five, I'd change the `>=` in the line rule to a `==`.", why: "Finds the exact spot. But it changes the rule for every customer, including those who like it as it is." },
        { grade: "weak", text: "No: the line has six stones, and the rule was five, so the game goes on until there's a real five.", why: "The code says otherwise. It is better to read the comparison than to guess from the name of the setting." },
        { grade: "weak", text: "I'd make an abstract `WinRule` with a factory now, so that we're prepared for all rules that may come.", why: "One comparison doesn't need a hierarchy. And it never says what happens today." },
      ],
    },
    {
      id: "tt-gravity",
      prompt: "Connect Four: stones fall to the lowest free cell of a column. What do you change in your engine?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "if \\(!board_\\.isEmpty\\(row, col\\)\\) return ttt::Status::CellTaken;" },
        { file: "board.h", pattern: "It knows nothing about turns or winning" },
        { file: "line_rule.h", pattern: "class LineWinRule" },
      ],
      options: [
        { grade: "strong", text: "The rest stays; new is a rule for where a stone may go. Do callers name a cell or a column?", detail: "On a 6x7 board with four to win everything works except one thing: today any empty cell is allowed. So I would add a placement rule that is asked before the stone is placed. The classic one allows every empty cell, the other one only a cell whose lower neighbour is filled or the edge. Then there are two ways to call it. If callers still name a cell, we need a new status for a floating stone. If they name a column, that is a new method, `drop(col)`, which finds the row and then calls `play`. I prefer `drop`, but then `play` must be closed for this game, or people can go round the rule.", why: "Sorts the parts into unchanged and new, and finds the open question in the interface." },
        { grade: "ok", text: "Only a `drop(col)` helper that looks for the lowest free row and calls `play`. The rest works as it is.", why: "Nearly enough, and a good start. But `play` stays open, so any caller can still put a stone in mid-air." },
        { grade: "weak", text: "I'd derive `ConnectFour` from the game and override `play` with a new version that includes gravity.", why: "The new `play` must repeat the win check, the history and the turn, and from then on both copies need care." },
        { grade: "weak", text: "The screen can work out the right row before it calls us, so nothing in the engine has to change.", why: "Then the rule lives in every client, and the engine accepts illegal games from the first one that gets it wrong." },
      ],
    },
    {
      id: "tt-huge-board",
      prompt: "Somebody calls `makeConfigurableGame(100000, 100000, 5)`. What happens?",
      dimension: "codeQuality",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_config.h", pattern: "bool valid\\(\\) const \\{ return rows_ >= 1 && cols_ >= 1 && winLength_ >= 1 && winLength_ <= std::max\\(rows_, cols_\\); \\}" },
        { file: "board.h", pattern: "cells_\\(static_cast<std::size_t>\\(rows\\) \\* cols, kEmpty\\)" },
      ],
      options: [
        { grade: "strong", text: "It passes the check and asks for 10 GB, a byte per cell. `valid()` has no upper limit.", detail: "`valid()` asks whether the game makes sense, and it does. Then `Board` creates ten billion cells. At best that throws `bad_alloc`, and in a build without exceptions, like the browser one, the program simply ends. If the numbers come from a user, one request can take down a server. I would add a largest size to `GameConfig`, as that is the one place that knows which boards are allowed, and return `nullptr` as for other bad sizes. The limit is a product question: 100x100 is plenty for people. If somebody really needs an endless board, a map of the filled cells replaces the vector inside `Board`.", why: "Does the sum, names the missing limit, and puts it where the other limits are." },
        { grade: "ok", text: "The `Board` tries to get a huge block of memory, which probably fails. I'd catch that and return `nullptr`.", why: "Right about the danger. But catching needs exceptions, and on many systems the memory is promised first and missed later." },
        { grade: "weak", text: "The index overflows, because 100000 times 100000 doesn't fit into an `int`, and so cells get mixed up.", why: "A good thing to look for, but the code converts to `size_t` before it multiplies, so the index is right." },
        { grade: "weak", text: "Nothing special. It's a legal size, and nobody would ever enter numbers like that for a board game.", why: "Somebody will, by mistake or on purpose. An input that a caller controls needs an upper limit." },
      ],
    },
    {
      id: "tt-scan-test",
      prompt: "You only look at the lines through the last stone. How do you convince me that no win is ever missed, on any board size?",
      dimension: "testing",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "line_rule.h", pattern: "Only lines through the last move can be new" },
        { file: "line_rule.h", pattern: "kDirections\\[4\\]\\[2\\] = \\{\\{0, 1\\}, \\{1, 0\\}, \\{1, 1\\}, \\{1, -1\\}\\}" },
      ],
      options: [
        { grade: "strong", text: "Play random games on random sizes, and after each move compare with a slow scan of the whole board. Plus a few by hand.", detail: "The slow version is easy to get right: start at every cell, go in each of four directions, count. It is no use in the game, but perfect as a judge, because it shares no idea with the fast one. I let both decide after every move of some hundred random games, with one to six rows and columns and every length that fits. Boards that are not square matter most, since a mix-up of rows and columns is invisible on 3x3. By hand I add one win per direction, one where the last stone goes into the middle of the line, and one at each edge, because these say clearly what broke.", why: "Uses a simple check that works differently, plus examples that point at the bug when they fail." },
        { grade: "ok", text: "One test for every row, column and diagonal of the 3x3 board, and the same for one bigger board.", why: "Good for 3x3, where there are only eight lines. It rarely covers the stone in the middle or boards that aren't square." },
        { grade: "weak", text: "The logic is simple: a new line has to contain the new stone. So a couple of examples will be enough.", why: "The argument is right, and the code can still be wrong, for example in one diagonal." },
      ],
    },
    {
      id: "tt-two-phones",
      prompt: "Two people play on two phones, and your engine runs on the server. X taps, the reply gets lost, and the phone sends the move again. What happens?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "ttt::Status play\\(int row, int col\\) override" },
        { file: "game_impl.h", pattern: "if \\(outcome_ != ttt::Outcome::InProgress\\) return ttt::Status::GameOver;" },
        { file: "game_impl.h", pattern: "int movesPlayed\\(\\) const override \\{ return history_\\.size\\(\\); \\}" },
      ],
      options: [
        { grade: "strong", text: "X gets `CellTaken` for a move that worked. I'd send a move number, and check who is sending.", detail: "The first call placed the stone, so the second finds the cell taken, or gets `GameOver` if the move won. The state is fine, but the player sees an error. If each request carries the number of moves the phone has seen, the server can compare it with `movesPlayed`: when the same move is already there, it answers Ok again. There is a second gap. `play` does not say who is playing, so X could also send O's move. The server knows which session is X, and compares it with `nextPlayer` before it calls `play`, all under one lock per game. I would keep both in the service, because the engine is also used by two people at one screen.", why: "Predicts the misleading answer, fixes it with a number the engine already has, and finds the missing player check." },
        { grade: "ok", text: "The second call is refused as `CellTaken`, so the game isn't damaged. The phone can just ignore that error.", why: "True for the state. But the same error also means that the opponent was there first, and the phone can't tell these apart." },
        { grade: "weak", text: "Then there are two stones for X, so I'd block the button on the phone until the answer arrives.", why: "The engine refuses a taken cell, so there is one stone. And the button doesn't help when the answer never arrives." },
        { grade: "red-flag", text: "That doesn't happen, since TCP makes sure that every message arrives exactly once and in order.", why: "TCP covers one connection. The phone lost that connection and sends a new request on another one." },
      ],
    },
    {
      id: "tt-early-draw",
      prompt: "Product writes: 'End the game as a draw as soon as nobody can win any more.' It should be in Friday's release. What do you answer?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "\\} else if \\(board_\\.full\\(\\)\\) \\{\\s*outcome_ = ttt::Outcome::Draw;" },
        { file: "game_impl.h", pattern: "the last move is always the one that ended it" },
      ],
      options: [
        { grade: "strong", text: "Yes to a simple version: draw when every line holds both marks. I'd show what it misses, and ask about the undo.", detail: "'Nobody can win' has two meanings. The simple one: every possible line already contains both marks. That is one scan per move, and easy to explain to players. The strict one also counts whose turn it is and how many cells are left. For example, one cell is free and only the other player could have used it. That needs a search, which is fine on 3x3 and far too slow on a large board. I would offer the simple one for Friday and show product a position that it ends a move late, so that nobody calls it a bug. In the code it replaces the check for a full board, and undo still works, because the game still ends on a move. My question back is whether players should see the reason, as a game that stops with free cells looks broken.", why: "Turns a vague sentence into a rule that can be built by Friday, with its limits on the table." },
        { grade: "ok", text: "Sure. After each move I'd check if any line is still open for one of them, and if not, it's a draw.", why: "That is the simple version, and it's fine. But product doesn't hear that some hopeless games will still go on." },
        { grade: "weak", text: "I'd say no: the official rule is that a draw needs a full board, and an engine should follow the rules.", why: "The result is the same either way, only sooner. It is a fair wish, and worth more than a reference to the rules." },
        { grade: "weak", text: "I'd search all continuations after each move, as only this is really correct, and move the release if needed.", why: "It is correct and cannot work on a 15x15 board. Product should choose between the versions before the date moves." },
      ],
    },
  ],
};
