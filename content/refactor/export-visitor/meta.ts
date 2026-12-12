import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "export-visitor",
  title: "dynamic_cast chains: export with a Visitor",
  goal: "Remove the three `dynamic_cast` chains in `toMarkdown`, `toHtml` and `wordCount`. Add a `NodeVisitor` interface with one pure virtual `visit` per node type, give `Node` a pure virtual `accept(NodeVisitor&) const`, let `Document::accept` walk the nodes in order, and turn each export into a visitor class. The node classes stop growing when a new export is added. Keep every existing test green.",
  concepts: ["Visitor pattern", "double dispatch", "open/closed for operations", "the expression problem", "dynamic_cast as a smell", "compile-time exhaustiveness"],
  targets: ["dynamic-cast-chain"],
  hints: [
    "Each export function asks every node \"are you a Heading? a Paragraph? ...\". The node already knows what it is: let it say so. And there is a quiet bug class here: a fifth node type would be skipped by all three exports without a warning.",
    "Forward-declare the four node classes, then write `class NodeVisitor` with a virtual destructor and `virtual void visit(const Heading&) = 0;` (and one for each other node). Add `virtual void accept(NodeVisitor& visitor) const = 0;` to `Node`, and in every node `void accept(NodeVisitor& visitor) const override { visitor.visit(*this); }`. Overload resolution on `*this` picks the right `visit`: that is the second dispatch.",
    "Add `void accept(NodeVisitor& visitor) const` to `Document` that calls `accept` on each node in order. Move each chain's branches into a visitor class (`MarkdownWriter`, `HtmlWriter`, `WordCounter`) that accumulates into a private member and exposes `result() const`. Keep `toMarkdown`, `toHtml` and `wordCount` as three-line wrappers so callers do not change, and keep `escapeHtml` where the HTML visitor uses it. Keep every `visit` pure in `NodeVisitor`, even when a visitor ignores a node: write the empty override.",
  ],
  wrong: [
    { dir: "html_unescaped", fails: "behaviour", failingTests: ["Html.EscapesText"], reason: "While moving the paragraph branch into `HtmlWriter`, the `escapeHtml` call was dropped. The happy-path test still passes because the sample text has no special characters; only the escaping test catches that `<b>` now reaches the page as markup. When a refactor moves code, diff the moved lines, not just the structure." },
    { dir: "code_words_counted", fails: "behaviour", failingTests: ["Words.CountsProseOnly"], reason: "Writing `WordCounter` felt like it needed something in every `visit`, so code blocks were counted too. The old chain skipped them on purpose (prose only). Empty overrides are a decision, not an omission: they say \"this node contributes nothing\" explicitly." },
    { dir: "visitor_with_defaults", fails: "goal", failingTests: ["Goal.EveryVisitorMustHandleEveryNode"], reason: "Gives `NodeVisitor` empty default `visit` functions so each visitor overrides only what it needs. Every test still passes, but it rebuilds the bug the refactor was meant to remove: add a `Table` node and every visitor silently ignores it, exactly like the old `if/else if` chain. Pure virtual visits turn that into a compile error at every visitor. Defaults are a fair choice for visitors that truly care about few nodes in a large, stable hierarchy, and it should be a stated trade-off." },
  ],
};
