# Editorial: flag-driven workflow

## The smell
There are two smells here, and they feed each other.
- **Flag arguments.** `review(false, "too long")` reads as "review, no, too long". The reader has to open the declaration to learn that `false` means reject. Each flag also hides two functions in one body: the `if (scheduled)` in `publish` is a fork between "publish now" and "publish later", and the guard `!approve && note.empty()` only makes sense for one branch. Every new caller can pass the wrong literal and the compiler will not notice.
- **State as a bag of booleans.** Five booleans describe 32 combinations, of which six are legal. Nothing in the type stops `approved_` and `published_` both being true; only the discipline of every method does, and each method checks the flags in a different order (`status()` tests `archived_` first, `publish` tests `approved_` first). Adding a seventh stage (say "legal hold") means re-reading every method to see which checks it must join.

The flags and the booleans are linked: the flag parameters exist because one method has to decide what to do for several stages and several intents at once.

## The refactor, in two moves
1. **Name the moves.** Split each flagged method into the two functions its `if` already contains: `approve`/`reject`, `publishNow`/`schedule`, `unpublish`/`archive`. Point `applyLine` at the new names. Call sites now say what they mean, and each function has only the guards that belong to it. This alone removes the Senior Review findings.
2. **Make each stage an object (State).** A `Stage` base has one virtual per action whose default is "refused". Each concrete stage overrides only the actions it allows and returns the next stage. `Article` holds one `std::unique_ptr<Stage>` and asks it. Illegal combinations can no longer be represented, `status()` and `actions()` come from the stage itself, and a new stage is one new class plus the transitions that lead to it.

Default refusal is deliberate. In a Visitor, empty default visits hide a forgotten case; in a State machine, "not allowed here" is the correct answer for almost every (stage, action) pair, and listing only the allowed moves keeps each class short. The goal test that walks every stage and checks "accepted exactly when listed" is what protects you from the downside: an override added without updating `actions()`, or the reverse.

## The safe sequence
1. Add the named functions next to the flagged ones, each calling the old function with its literal. Point `applyLine` at them. Run the suite.
2. Move each guard into the named function it belongs to and inline the old body; delete the flagged function. Check the split guards against the old conditions line by line (the `reject` note rule and the two meanings of `withdraw(false)` are where this goes wrong). Run the suite after each one.
3. Introduce `Stage` with one subclass per stage, initially used only by `status()`. Run the suite.
4. Move one action at a time into the stages, deleting the matching boolean checks. When no method reads a boolean, delete the booleans. Run the suite after each action.
5. Add `actions()` per stage.

## Design notes and trade-offs
- **State classes vs an `enum class` and a `switch`.** For six stages and eight actions, an enum plus one `switch` per action is shorter and puts each action's whole story in one place, which some teams prefer. State classes put each stage's story in one place instead. Choose by the axis that changes: if new stages arrive (holds, embargoes, translations pending), State keeps each change local; if new actions arrive more often, the switch form does. A transition table (`std::map<std::pair<Stage, Action>, Stage>`) is a third option when transitions are pure data with no guards; here half of them have guards (body not empty, note present, time in the future), so code fits better than data.
- **Where the data lives.** The stages here are stateless and receive an `ArticleData&`. Stage-specific data could live inside the stage object instead (the publish time inside `ScheduledStage`), which makes "a scheduled article has a time" a type fact; the cost is copying data across transitions. Either is defensible; say which and why.
- **Allocating a stage per transition.** Each move allocates a small object. That is irrelevant for an editorial workflow; in a hot loop you would keep one static instance per stateless stage and hold a `const Stage*`, or use the enum form.
- **Command, the other half.** When the flag means "also record this for undo" or "do it later", the fix is a Command object (an action with `execute`/`undo`, queued or logged) rather than a State. The question to ask a flag is: does it choose *what* to do (split the function), *what mode we are in* (State), or *when and whether to record it* (Command)?
- **When a `bool` parameter is fine.** A setter (`setVisible(bool)`) takes a value, not a mode; Senior Review exempts `set*` names. A boolean that is genuinely data (a checkbox in a form object) is also fine. The smell is a literal `true`/`false` at a call site that selects behaviour.

## Over-applying it
A two-stage toggle (`open`/`closed`) does not need a class hierarchy; a `bool` field with two named methods is clearer. State also hides the overall machine: no single file shows every transition. Keep a short transition table in a comment or a test (the "listed exactly when accepted" walk doubles as one), and do not introduce State until there are enough stages that the boolean checks have started to disagree.

## Interview signal
- **SDE II:** spots the flag arguments, splits them into named methods without changing behaviour, and keeps the guards with the right half.
- **Senior:** replaces the boolean bag with one state representation, explains why illegal states should be unrepresentable, compares State classes with an enum and a switch, and writes a test that enumerates stages and actions.
- **Staff:** discusses where the workflow definition should live as it grows (code, a table, or configuration per publication), how to migrate stored articles from five booleans to one stage column, and how to keep an audit log of transitions (which is where Command comes back).

## Follow-ups
- Add a "legal hold" stage that can be entered from any stage except archived and returns to the stage it came from. Which classes change, and where is "the stage it came from" stored?
- Record every successful transition with a timestamp so an editor can see the article's history. Is that a Command log, an observer on the stage swap, or both?
- Persist the article. What do you store for the stage, and what happens to the stored value when a stage is renamed?
