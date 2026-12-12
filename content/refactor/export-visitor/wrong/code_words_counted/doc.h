#pragma once
#include <algorithm>
#include <memory>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

constexpr int kMinHeadingLevel = 1;
constexpr int kMaxHeadingLevel = 6;

class Heading;
class Paragraph;
class Image;
class CodeBlock;

// One visit per node type, all pure: adding a node type breaks the build of every visitor until it
// says what to do with it.
class NodeVisitor {
 public:
  virtual ~NodeVisitor() = default;
  virtual void visit(const Heading& heading) = 0;
  virtual void visit(const Paragraph& paragraph) = 0;
  virtual void visit(const Image& image) = 0;
  virtual void visit(const CodeBlock& code) = 0;
};

class Node {
 public:
  virtual ~Node() = default;
  // Double dispatch: the node knows its own type and calls the matching visit.
  virtual void accept(NodeVisitor& visitor) const = 0;
};

class Heading final : public Node {
 public:
  void accept(NodeVisitor& visitor) const override { visitor.visit(*this); }
  Heading(int level, std::string text)
      : level_(std::clamp(level, kMinHeadingLevel, kMaxHeadingLevel)), text_(std::move(text)) {}
  int level() const { return level_; }
  const std::string& text() const { return text_; }

 private:
  int level_;
  std::string text_;
};

class Paragraph final : public Node {
 public:
  void accept(NodeVisitor& visitor) const override { visitor.visit(*this); }
  explicit Paragraph(std::string text) : text_(std::move(text)) {}
  const std::string& text() const { return text_; }

 private:
  std::string text_;
};

class Image final : public Node {
 public:
  void accept(NodeVisitor& visitor) const override { visitor.visit(*this); }
  Image(std::string alt, std::string src) : alt_(std::move(alt)), src_(std::move(src)) {}
  const std::string& alt() const { return alt_; }
  const std::string& src() const { return src_; }

 private:
  std::string alt_;
  std::string src_;
};

class CodeBlock final : public Node {
 public:
  void accept(NodeVisitor& visitor) const override { visitor.visit(*this); }
  CodeBlock(std::string language, std::string source) : language_(std::move(language)), source_(std::move(source)) {}
  const std::string& language() const { return language_; }
  const std::string& source() const { return source_; }

 private:
  std::string language_;
  std::string source_;
};

class Document {
 public:
  void add(std::unique_ptr<Node> node) { nodes_.push_back(std::move(node)); }
  const std::vector<std::unique_ptr<Node>>& nodes() const { return nodes_; }
  void accept(NodeVisitor& visitor) const {
    for (const auto& node : nodes_) node->accept(visitor);
  }

 private:
  std::vector<std::unique_ptr<Node>> nodes_;
};

inline std::string escapeHtml(const std::string& text) {
  std::string out;
  for (const char c : text) {
    if (c == '&') out += "&amp;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '"') out += "&quot;";
    else out += c;
  }
  return out;
}

inline int countWords(const std::string& text) {
  std::istringstream in(text);
  std::string word;
  int words = 0;
  while (in >> word) ++words;
  return words;
}

class MarkdownWriter final : public NodeVisitor {
 public:
  void visit(const Heading& heading) override {
    out_ += std::string(static_cast<std::size_t>(heading.level()), '#') + " " + heading.text() + "\n\n";
  }
  void visit(const Paragraph& paragraph) override { out_ += paragraph.text() + "\n\n"; }
  void visit(const Image& image) override { out_ += "![" + image.alt() + "](" + image.src() + ")\n\n"; }
  void visit(const CodeBlock& code) override { out_ += "```" + code.language() + "\n" + code.source() + "\n```\n\n"; }
  const std::string& result() const { return out_; }

 private:
  std::string out_;
};

class HtmlWriter final : public NodeVisitor {
 public:
  void visit(const Heading& heading) override {
    const std::string tag = "h" + std::to_string(heading.level());
    out_ += "<" + tag + ">" + escapeHtml(heading.text()) + "</" + tag + ">\n";
  }
  void visit(const Paragraph& paragraph) override { out_ += "<p>" + escapeHtml(paragraph.text()) + "</p>\n"; }
  void visit(const Image& image) override {
    out_ += "<img src=\"" + escapeHtml(image.src()) + "\" alt=\"" + escapeHtml(image.alt()) + "\">\n";
  }
  void visit(const CodeBlock& code) override {
    out_ += "<pre><code class=\"language-" + escapeHtml(code.language()) + "\">" + escapeHtml(code.source()) + "</code></pre>\n";
  }
  const std::string& result() const { return out_; }

 private:
  std::string out_;
};

// Prose only: headings and paragraphs count, image captions and code do not.
class WordCounter final : public NodeVisitor {
 public:
  void visit(const Heading& heading) override { words_ += countWords(heading.text()); }
  void visit(const Paragraph& paragraph) override { words_ += countWords(paragraph.text()); }
  void visit(const Image&) override {}
  void visit(const CodeBlock& code) override { words_ += countWords(code.source()); }
  int result() const { return words_; }

 private:
  int words_ = 0;
};

inline std::string toMarkdown(const Document& doc) {
  MarkdownWriter writer;
  doc.accept(writer);
  return writer.result();
}

inline std::string toHtml(const Document& doc) {
  HtmlWriter writer;
  doc.accept(writer);
  return writer.result();
}

inline int wordCount(const Document& doc) {
  WordCounter counter;
  doc.accept(counter);
  return counter.result();
}
