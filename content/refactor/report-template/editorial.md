# Editorial: copy-paste reports

## The smell
`csv()` and `markdown()` are one algorithm written twice: select the lines, sort them, add them up, write them out. Duplicated code is not wrong today; it is wrong the day someone fixes the sort in one copy and not the other, and the reports disagree about the same numbers. Senior Review sees the symptom (two functions over 40 lines); the cause is that the fixed steps and the varying steps are tangled in each body.

## Separate the skeleton from the hooks
Diff the two functions line by line:
- **Identical:** the voided-line filter, the region filter, the three-key sort, the totals. That is the skeleton.
- **Different:** the header, how one row is written, the footer. Those are the hooks.
- **Looks alike, is not:** the escaping loops. CSV quotes a field containing a comma or a quote and doubles inner quotes; Markdown backslash-escapes a pipe and leaves commas alone. They are two rules that happen to be loops over characters. Merging them changes output, and the suite catches it.

The last group is the interview point of this module: only accidental differences are removed. Intentional differences become hooks (or helpers each hook calls).

## The safe sequence
1. Add `SalesReport` with `render` and the hooks. Move the filter and sort into its private `selectAndSort`. Nothing uses it yet; compile.
2. Write `CsvReport` and point `SalesReports::csv` at it. Run the suite: the CSV tests check the skeleton and the CSV hooks together.
3. Write `MarkdownReport` and point `markdown` at it. Run the suite again.
4. Delete the old bodies. Each entry point is now one line.

## Design notes and trade-offs
- **Why non-virtual `render`?** This is the non-virtual interface idiom. If `render` were virtual, a format could override it and skip the voided-line filter, which is exactly the bug the skeleton exists to prevent. The base owns the order of steps; subclasses fill in blanks. Hooks are `protected` because callers have no reason to call `row` on its own.
- **Template Method vs Strategy.** The alternative is composition: a `ReportFormat` interface with the three functions, passed to one `ReportRenderer`. Strategy lets you swap the format at run time and test the skeleton with a fake format without inheritance; Template Method keeps one object per format and is less wiring. With three tiny hooks and no run-time switching, Template Method is the lighter choice; if formats also needed per-instance configuration or the skeleton itself had variants, prefer Strategy. Both remove the duplication.
- **Building strings vs streaming.** `render` returns a `std::string`, as the old API did. For large exports the next step is writing to a `std::ostream&`, which changes the hook signatures; the skeleton stays the same.
- **Sorting a copy.** `selectAndSort` copies the matching lines so the caller's vector is untouched. For millions of lines, sort indices or pointers instead.

## Over-applying it
A base class for two five-line functions that will never gain a third sibling is more structure than the duplication it removes. The rule of three is a reasonable default: tolerate two copies, extract on the third, unless the copies are long, change together often (they did here), or have already drifted. Deep template-method hierarchies, where hooks call hooks across several levels, are harder to follow than the duplication they replaced.

## Interview signal
SDE II: extracts a base class and keeps the tests green. Senior: diffs the copies before merging, keeps the intentional differences (escaping) as hooks, makes the skeleton non-virtual so it cannot be bypassed, and can say when Strategy would be the better fit. Staff: talks about the cost of a format change across teams (who owns `SalesReport`, how a new format is reviewed) and about streaming large exports.

## Follow-ups
- A format needs a subtotal row per region. Is that a new hook, a new skeleton, or a different design?
- Finance wants the CSV in the customer's currency. Which object learns about exchange rates?
- How would you test the skeleton once, independently of any real format?
