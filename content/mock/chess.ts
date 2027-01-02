import type { ReviewBank } from "@/lib/mock/types";

export const bank: ReviewBank = {
  workshopId: "chess",
  questions: [
    {
      id: "ch-recaptured-corner",
      prompt: "White's knight takes the rook on h8, and Black takes back with the other rook. King on e8, rook on h8, nothing in between. May Black castle there?",
      dimension: "design",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "special_move.h", pattern: "static bool touches\\(const Move& move, Square square\\) \\{ return move\\.from == square \\|\\| move\\.to == square; \\}" },
        { file: "position.h", pattern: "struct CastleRights" },
      ],
      options: [
        { grade: "strong", text: "No. The right is stored, and it was lost when the knight landed on h8. Nothing brings it back.", detail: "The board looks perfect for castling, and that is the point: the board cannot tell where a rook came from. So the right is stored in the position, one flag per side and wing. Every move that starts or ends on a corner clears the flag for that corner. Here the knight's capture already did it, and Black's recapture touches h8 again and changes nothing. One rule, 'the square was touched', covers a rook that leaves, a rook that is captured and a rook that replaces it. Nothing ever sets a flag back to true except `undo`, which restores the whole position.", why: "Gets the trap right, and explains why the board alone cannot answer it." },
        { grade: "ok", text: "No, because the rook that stands on h8 now has moved before, and castling needs a rook that never moved.", why: "The correct chess rule. What is missing is how the program knows this, as a rook has no memory." },
        { grade: "weak", text: "Yes: the king has never moved, there's a rook in the corner, and the squares between them are free.", why: "This is what code says that looks only at the board. It allows a move that the rules forbid." },
        { grade: "weak", text: "I'd give each piece a `hasMoved` flag, and then look at the flags of the king and the rook on h8.", why: "It works, and the flag is then copied with each piece and restored on undo. But it doesn't explain this design." },
      ],
    },
    {
      id: "ch-silent-queen",
      prompt: "A player wanted a knight, but the app called `move(\"a7\", \"a8\")` without the last argument. What happens, and do you like it?",
      dimension: "codeQuality",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "if \\(!chosen\\) return chess::Status::InvalidPromotion;" },
        { file: "game_impl.h", pattern: "if \\(!promotes\\(options\\.front\\(\\)\\)\\) return &options\\.front\\(\\);" },
      ],
      options: [
        { grade: "strong", text: "A queen, and we return Ok. I'd rather have a status which says that a choice is needed.", detail: "`promoteTo` defaults to a queen. That is convenient in tests and for the most common choice, but here the app forgot to ask, and our answer is Ok. The mistake is found by a player in the middle of a game. A king or a pawn as the choice is refused with `InvalidPromotion`, so the only case without a complaint is the forgotten one. I would make the argument a `std::optional` with no default piece: for a promotion without a choice, the move is refused and the app shows its dialog. Existing callers that rely on the queen would notice, so I would announce the change, or add it as a second method first.", why: "Knows what the default does, sees that it hides a mistake in the caller, and offers a way to change it safely." },
        { grade: "ok", text: "It silently becomes a queen. That's what players want nearly always, so I think the default is acceptable.", why: "Right about the behaviour, and a defensible view. But it skips the cost: the app's bug stays invisible." },
        { grade: "weak", text: "It returns `InvalidPromotion`, so the app finds out and can show the dialog with the four pieces.", why: "That would be good, but it isn't so. That status is only for a king or a pawn as the choice." },
        { grade: "weak", text: "The pawn stays a pawn on a8 until the app calls again and tells us which piece it should become.", why: "A pawn on the last rank isn't a legal position, and the turn has already passed to the other side." },
      ],
    },
    {
      id: "ch-new-piece",
      prompt: "We want a fairy piece that moves like a bishop or a knight. The comment says 'a new piece is a new entry'. Is that true?",
      dimension: "extensibility",
      level: "SDE2",
      trigger: { kind: "always" },
      evidence: [
        { file: "piece_rules.h", pattern: "no switch, so a new piece is a new entry" },
        { file: "piece_rules.h", pattern: "std::array<std::unique_ptr<PieceRules>, 6> rules_;" },
        { file: "position_parser.h", pattern: "static const std::string kKinds = \"pnbrqk\";" },
        { file: "piece_rules.h", pattern: "\\{chess::Kind::Queen, chess::Kind::Rook, chess::Kind::Bishop, chess::Kind::Knight\\}" },
      ],
      options: [
        { grade: "strong", text: "For its moves. But the array has size 6, and the parser and the promotion have their own.", detail: "The movement is easy: a rule that asks a slide rule and a step rule and joins the results, plus one entry in the table. Check, pins and legal moves then work, because they only ask the rules. But three other places know the pieces. The array of rules has a fixed size of 6, so a seventh kind writes past its end, which is the worst one, as nothing warns us. The parser finds a kind by its position in the text \"pnbrqk\", so the letter must be in the same place as in the enum. And the pawn has a fixed list of what it may become, which is a question for product. I would add a `Count` value at the end of the enum and use it for the array.", why: "Checks the comment against the code, and ranks the places by how badly they fail." },
        { grade: "ok", text: "Yes: one new enum value, one new rule class that joins the two, and one more line in the `RuleTable`.", why: "That is the idea of the design, and it's right for the moves. Done exactly like this, the table writes past its end." },
        { grade: "weak", text: "No, I'd need to extend the check detection, the pins and the checkmate test for the new piece as well.", why: "These only ask the rules for the attacked squares, so they work for a piece they've never heard of." },
        { grade: "weak", text: "I'd derive it from the bishop's rule and add the knight's jumps in the subclass, so there's less code.", why: "It is not a kind of bishop, and the other places that know the six pieces aren't mentioned at all." },
      ],
    },
    {
      id: "ch-borrowed-parts",
      prompt: "In your game object, the move generator holds references to the rule book and the detector next to it. What can go wrong with that?",
      dimension: "design",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_queries.h", pattern: "RuleBook rules_;\\s*CheckDetector detector_;\\s*MoveApplier applier_;\\s*MoveGenerator generator_;" },
        { file: "move_generator.h", pattern: "const RuleBook& rules_;\\s*const CheckDetector& detector_;" },
        { file: "game_impl.h", pattern: "return std::make_unique<GameImpl>\\(rules, start\\);" },
      ],
      options: [
        { grade: "strong", text: "Moving the object: the references still point into the old one. And the member order matters.", detail: "The members are built in the order in which they are declared, so the rule book has to come first. If somebody sorts them, we use an object before it exists. The second risk is worse. A copy does not compile, as the rule book holds `unique_ptr`s. But a move does compile: the references then still point at the members of the old object, and when that is gone, each call reads freed memory. Today it is safe, because `create` builds the game on the heap and it stays there. Nothing says so, though. I would delete the move constructor and move assignment, so the compiler keeps the promise, and add one comment about the order.", why: "Names both hidden conditions, knows which one the compiler lets through, and has a one-line fix." },
        { grade: "ok", text: "The references could dangle if the rule book were destroyed first, but all of them live in the same object.", why: "Right for the normal end of life. It misses that moving the object separates the references from their targets." },
        { grade: "weak", text: "References are always safe, because other than pointers they can't be null. So there's nothing to fear here.", why: "Not null does not mean still alive. A reference to a destroyed object is undefined behaviour." },
        { grade: "weak", text: "I'd use `shared_ptr` for all of these parts, and then nobody has to think about lifetimes any more.", why: "It removes the danger, but it says that the parts have several owners, which is wrong, and hides who owns what." },
      ],
    },
    {
      id: "ch-repetition",
      prompt: "Add the draw by repetition: the same position for the third time. You already store all positions. What is left to do?",
      dimension: "extensibility",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "game_impl.h", pattern: "std::vector<Position> history_;" },
        { file: "special_move.h", pattern: "if \\(move\\.kind == MoveKind::DoublePush\\) position\\.enPassant =" },
        { file: "game_queries.h", pattern: "Works out whether the game is over; call after every change of the position" },
      ],
      options: [
        { grade: "strong", text: "Define 'same': pieces, side to move, castling rights, and en passant only if it can be played. Ask if a player must claim.", detail: "The counting is simple. Equality is the work, as `Position` has no comparison yet. Two boards that look the same differ if a side may no longer castle. And there is a trap: we store the skipped square after every double step, even if no pawn can capture there. Under the rules that only counts when the capture is possible, so a plain comparison would miss some repetitions. Then the meaning: under the FIDE rules a player may claim a draw at the third time, and at the fifth the game ends by itself. So it is either a new outcome or a new call, and I would ask. Last, `refresh` sees only the current position, so the count belongs where the history is. Undo then works without more code.", why: "Sees that the comparison is the hard part, finds the trap in the stored data, and asks the right rule question." },
        { grade: "ok", text: "I'd add a comparison for positions and count after each move how often the current one is in the history.", why: "The right skeleton. But what a comparison has to include, and what it must ignore, is the real question here." },
        { grade: "weak", text: "I'd compare the last move with the earlier ones. If the players go back and forth three times, it's a draw.", why: "The rule is about positions, not moves. The same position can come back by a different way and much later." },
        { grade: "weak", text: "I'd compare the boards, as two positions are the same when the same pieces are on the same squares.", why: "It forgets the side to move and the rights, and would end games that are not drawn." },
      ],
    },
    {
      id: "ch-perft",
      prompt: "From the starting position, your engine finds 197,281 positions after four plies, exactly the published number. Are you done testing?",
      dimension: "testing",
      level: "Senior",
      trigger: { kind: "always" },
      evidence: [
        { file: "move_generator.h", pattern: "void legalFrom\\(const Position& position, Square from, std::vector<Move>& out\\) const" },
        { file: "rule_book.h", pattern: "specials_\\.push_back\\(std::make_unique<EnPassantRule>\\(pieces_\\)\\);" },
      ],
      options: [
        { grade: "strong", text: "No: there's no castling, en passant or promotion in the first four plies. I need positions built for these, and undo tests.", detail: "The number is strong evidence for the normal moves, blocking and simple checks. But in four plies no side can castle, capture en passant or promote, so all three could be broken and the count would still be right. I would add positions made for this purpose, with published counts: castling through attacked squares, pinned pawns, an en passant capture that opens a rank, promotions with a capture. If a count is wrong, I compare the counts below each first move to find the broken one. And this method only tests the move generator. It says nothing about the order of the error codes, about `undo`, or about telling checkmate from stalemate, so these get their own tests.", why: "Knows what the number does not contain, which is the difference between quoting a method and using it." },
        { grade: "ok", text: "Nearly. I'd go a few plies deeper, because more positions find more mistakes, and then I'd trust it.", why: "Depth does help, and en passant appears at five. But chosen positions find the same bugs sooner and say what broke." },
        { grade: "weak", text: "Yes. Nearly two hundred thousand positions can't match by chance, so the rules must all be right.", why: "It isn't chance. The special moves simply don't occur, so the count can't show whether they work." },
        { grade: "weak", text: "No, I'd write a test for each piece on each square instead, as the number doesn't tell me what's wrong.", why: "Those are useful for a single piece, but pins, checks and special moves come from pieces working together." },
      ],
    },
    {
      id: "ch-saved-games",
      prompt: "Support writes: 'After resuming a saved game, people can castle although their king has moved.' The app saves the eight rows. What do you do?",
      dimension: "communication",
      level: "Staff",
      trigger: { kind: "always" },
      evidence: [
        { file: "position_parser.h", pattern: "A king on its home square and a rook of its colour in a corner count as never moved" },
        { file: "position_parser.h", pattern: "inferCastleRights\\(position\\);" },
      ],
      options: [
        { grade: "strong", text: "Explain that the rows don't contain the past. From now on save the moves and replay them, and say what old saves can't get back.", detail: "Eight rows say where the pieces are, and not what happened. When we load them, we have to guess, and our contract says: a king at home has never moved. En passant gets lost in the same way, and so does the list of moves that can be undone. The engine keeps its contract, and the saved file is too small. The list of moves is the better format. It is short, we replay it through `move`, and every right comes out correct. Old saves cannot be repaired, since the information was never written. I would load them as now, mark those games, and for rated games let the players agree before they go on. Support gets two sentences to send to people today. And I would say openly that our interface invited this mistake.", why: "Finds the cause in an agreed assumption, fixes the format, and is honest about what stays broken." },
        { grade: "ok", text: "I'd add the castling rights and the en passant square to the saved file, and read them when a game is loaded.", why: "This fixes new games. But nobody has told support what to say, and the undo history is still lost." },
        { grade: "weak", text: "I'd change the parser so that castling is never allowed in a loaded game. Then nobody gets an unfair move.", why: "Now players lose a right that they really have. One wrong guess replaces the other." },
        { grade: "red-flag", text: "The engine does exactly what the header says, so the app team has to fix the way they save their games.", why: "The header does say so. But players are affected now, and you know both the cause and the cure." },
      ],
    },
  ],
};
