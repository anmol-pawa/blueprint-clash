# Editorial: dynamic_cast export chains

## The smell
Three functions each loop over the nodes and ask every one "what are you?" with a chain of `dynamic_cast`s. The pattern has three costs:
- **Duplication of the type switch.** The list of node types is written out once per operation. Three operations today, six once the queued requests land.
- **Silent gaps.** Add a `Table` node and nothing fails to compile. Every chain falls off its last `else if` and the table vanishes from every export. The bug shows up in production as missing content, not in the build.
- **Cost and coupling.** `dynamic_cast` walks type information at run time (cheap, but not free, and it needs RTTI), and every operation depends on every concrete node class.

Senior Review's `dynamic-cast-chain` rule fires when one function casts twice or more: one cast can be a legitimate escape hatch; a chain is a type switch written by hand.

## Two ways out, and why Visitor here
The first fix to consider is a virtual function on the base: `virtual std::string toMarkdown() const = 0;`. That is the right answer when the set of **operations** is small and stable and the set of **types** grows. It is the wrong one here: the backlog is new operations (plain text, table of contents, link checking), and each would add a method to every node class. Exporters would also drag HTML escaping and word-splitting into the content model.

Visitor flips the trade-off. The node types are fixed, operations are open: each operation is a class with one `visit` per node type, written without touching the nodes. This is the "expression problem": with classes you can add types cheaply or operations cheaply, not both. Pick the axis that is actually changing.

## How double dispatch works
`node->accept(visitor)` is a virtual call, so it lands in the concrete node's `accept` (first dispatch, on the node's type). Inside, `visitor.visit(*this)` is another virtual call on the visitor, and because `*this` has the static type `const Heading&`, overload resolution picks `visit(const Heading&)` at compile time (second dispatch, on the visitor's type). No casts, no type tags.

## The safe sequence
1. Forward-declare the node classes and add `NodeVisitor` with four pure `visit` functions. Nothing uses it yet. Run the suite.
2. Add the pure `accept` to `Node` and the one-line override to each node. Add `Document::accept`. Run the suite.
3. Move one export at a time into a visitor, keeping the free function as a wrapper so callers and tests do not change: `MarkdownWriter`, then `HtmlWriter`, then `WordCounter`. Diff each moved branch against the original: this is where escaping or a deliberate skip gets lost. Run the suite after each.
4. Delete the chains. Senior Review should now show no `dynamic-cast-chain` findings.

## Design notes and trade-offs
- **Pure visits are the point.** Empty defaults in `NodeVisitor` are tempting (a visitor that cares about images only writes one function), but they recreate the silent skip. Keep them pure and write the empty overrides; each one is a visible decision. If a large hierarchy makes that painful, a separate `DefaultVisitor` base with explicit empty bodies lets each visitor opt in to "ignore by default" knowingly.
- **Adding a node type is now expensive, on purpose.** A new `Table` means a new `visit` in `NodeVisitor` and in every visitor. That cost is the compiler finding every place that must decide what a table means.
- **`const` visitors vs result accumulation.** These visitors accumulate into a member and expose `result()`. An alternative is a visitor that returns values; C++ virtual functions cannot be templates, so returning values usually means a templated `accept` over a closed set, or `std::variant`.
- **`std::variant` + `std::visit`.** If nodes were values (`std::variant<Heading, Paragraph, Image, CodeBlock>`), `std::visit` with an overloaded lambda set gives compile-time exhaustiveness without any `accept` boilerplate or heap allocation. It suits closed hierarchies owned by one team; the class-based Visitor suits hierarchies that also need runtime polymorphism elsewhere (here, `Document` stores `unique_ptr<Node>`).
- **Cyclic includes.** Visitor couples the visitor interface to every node type and every node to the visitor interface. In one header that is a forward declaration; across files, keep `NodeVisitor` in its own header that only forward-declares the nodes.
- **Traversal belongs somewhere.** Here `Document::accept` owns the order. For trees (nested lists, sections), decide whether the node's `accept` recurses into children or the visitor drives; mixing both visits nodes twice.

## Over-applying it
Visitor is heavy for two types or one operation: a virtual function, or even a single `if`, is clearer. It is also the wrong choice when new types arrive often from many teams (plug-in node types), because each one forces edits to every visitor. If you cannot say which axis changes more, start with virtual functions and move to Visitor when the second or third outside operation appears.

## Interview signal
- **SDE II:** recognises the chain as a type switch, replaces it with polymorphism, implements `accept`/`visit` correctly.
- **Senior:** chooses Visitor over virtual methods because the operations axis is the one changing, explains double dispatch, keeps visits pure and can say what adding a node type now costs.
- **Staff:** frames it as the expression problem, compares class-based Visitor with `std::variant` + `std::visit` and with plug-in registries, and plans an incremental migration (wrappers first, one export at a time) that keeps the public API stable.

## Follow-ups
- Add a `List` node that contains child nodes. Where does traversal live, and how does `MarkdownWriter` know the nesting depth?
- Add a `PlainTextWriter` and a `TableOfContents` visitor. How many files change?
- Rewrite the model with `std::variant` and `std::visit`. What do you gain and what do you lose?
