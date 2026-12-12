# dynamic_cast export chains

A document editor stores its content as a list of nodes (`Heading`, `Paragraph`, `Image`, `CodeBlock`) and exports it three ways. Each export is a loop with an `if (dynamic_cast...) else if (dynamic_cast...)` chain, and the next request is already queued: a plain-text export, a table-of-contents builder and a link checker. Each one would copy the chain again. Worse, when someone adds a node type, every chain skips it silently. Senior Review flags each chain.

**Your goal:** introduce a Visitor so new operations live outside the node classes, and so a new node type is a compile error in every operation instead of a silent skip. The hidden goal tests write their own visitors against this interface:

```cpp
class NodeVisitor {
 public:
  virtual ~NodeVisitor() = default;
  virtual void visit(const Heading& heading) = 0;   // one pure visit per node type
  virtual void visit(const Paragraph& paragraph) = 0;
  virtual void visit(const Image& image) = 0;
  virtual void visit(const CodeBlock& code) = 0;
};

class Node {
 public:
  virtual ~Node() = default;
  virtual void accept(NodeVisitor& visitor) const = 0;
};

void Document::accept(NodeVisitor& visitor) const;    // visits nodes in order
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green: Markdown and HTML output byte for byte, HTML escaping, heading levels clamped to 1-6, and word counts that include only headings and paragraphs.
- Keep the file name `doc.h`, the node classes and their getters, `Document::add` and `nodes()`, and the free functions `toMarkdown`, `toHtml` and `wordCount`.
- Hidden goal tests add a new operation (collect image sources) and a tracing visitor without touching any node class, call `accept` on a single node through a `const Node&`, and check that `NodeVisitor` and `Node` are abstract.
- You are scored on the suite staying green, the goal tests, the `dynamic-cast-chain` findings removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
