#pragma once
#include <algorithm>
#include <memory>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

constexpr int kMinHeadingLevel = 1;
constexpr int kMaxHeadingLevel = 6;

class Node {
 public:
  virtual ~Node() = default;
};

class Heading : public Node {
 public:
  Heading(int level, std::string text)
      : level_(std::clamp(level, kMinHeadingLevel, kMaxHeadingLevel)), text_(std::move(text)) {}
  int level() const { return level_; }
  const std::string& text() const { return text_; }

 private:
  int level_;
  std::string text_;
};

class Paragraph : public Node {
 public:
  explicit Paragraph(std::string text) : text_(std::move(text)) {}
  const std::string& text() const { return text_; }

 private:
  std::string text_;
};

class Image : public Node {
 public:
  Image(std::string alt, std::string src) : alt_(std::move(alt)), src_(std::move(src)) {}
  const std::string& alt() const { return alt_; }
  const std::string& src() const { return src_; }

 private:
  std::string alt_;
  std::string src_;
};

class CodeBlock : public Node {
 public:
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

// Every export asks each node what it is. A node type nobody listed is skipped silently.
inline std::string toMarkdown(const Document& doc) {
  std::string out;
  for (const auto& node : doc.nodes()) {
    if (const auto* heading = dynamic_cast<const Heading*>(node.get())) {
      out += std::string(static_cast<std::size_t>(heading->level()), '#') + " " + heading->text() + "\n\n";
    } else if (const auto* paragraph = dynamic_cast<const Paragraph*>(node.get())) {
      out += paragraph->text() + "\n\n";
    } else if (const auto* image = dynamic_cast<const Image*>(node.get())) {
      out += "![" + image->alt() + "](" + image->src() + ")\n\n";
    } else if (const auto* code = dynamic_cast<const CodeBlock*>(node.get())) {
      out += "```" + code->language() + "\n" + code->source() + "\n```\n\n";
    }
  }
  return out;
}

inline std::string toHtml(const Document& doc) {
  std::string out;
  for (const auto& node : doc.nodes()) {
    if (const auto* heading = dynamic_cast<const Heading*>(node.get())) {
      const std::string tag = "h" + std::to_string(heading->level());
      out += "<" + tag + ">" + escapeHtml(heading->text()) + "</" + tag + ">\n";
    } else if (const auto* paragraph = dynamic_cast<const Paragraph*>(node.get())) {
      out += "<p>" + escapeHtml(paragraph->text()) + "</p>\n";
    } else if (const auto* image = dynamic_cast<const Image*>(node.get())) {
      out += "<img src=\"" + escapeHtml(image->src()) + "\" alt=\"" + escapeHtml(image->alt()) + "\">\n";
    } else if (const auto* code = dynamic_cast<const CodeBlock*>(node.get())) {
      out += "<pre><code class=\"language-" + escapeHtml(code->language()) + "\">" + escapeHtml(code->source()) + "</code></pre>\n";
    }
  }
  return out;
}

// Prose only: headings and paragraphs count, image captions and code do not.
inline int wordCount(const Document& doc) {
  int words = 0;
  for (const auto& node : doc.nodes()) {
    if (const auto* heading = dynamic_cast<const Heading*>(node.get())) {
      words += countWords(heading->text());
    } else if (const auto* paragraph = dynamic_cast<const Paragraph*>(node.get())) {
      words += countWords(paragraph->text());
    }
  }
  return words;
}
