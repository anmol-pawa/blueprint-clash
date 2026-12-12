#include <memory>
#include <string>
#include <type_traits>
#include <vector>
#include "bp_test.h"
#include "doc.h"

namespace {
// A brand-new operation written outside the node classes: the reason to choose Visitor.
class ImageCollector final : public NodeVisitor {
 public:
  void visit(const Heading&) override {}
  void visit(const Paragraph&) override {}
  void visit(const Image& image) override { sources.push_back(image.src()); }
  void visit(const CodeBlock&) override {}
  std::vector<std::string> sources;
};

class Trace final : public NodeVisitor {
 public:
  void visit(const Heading& heading) override { order += "h" + std::to_string(heading.level()) + " "; }
  void visit(const Paragraph&) override { order += "p "; }
  void visit(const Image&) override { order += "img "; }
  void visit(const CodeBlock& code) override { order += "code:" + code.language() + " "; }
  std::string order;
};

Document mixed() {
  Document doc;
  doc.add(std::make_unique<Heading>(1, "Title"));
  doc.add(std::make_unique<Image>("a", "one.png"));
  doc.add(std::make_unique<Paragraph>("text"));
  doc.add(std::make_unique<CodeBlock>("py", "print(1)"));
  doc.add(std::make_unique<Image>("b", "two.png"));
  return doc;
}
}  // namespace

TEST(Goal, NewOperationWithoutTouchingNodes) {
  ImageCollector collector;
  mixed().accept(collector);
  const std::vector<std::string> want = {"one.png", "two.png"};
  EXPECT_TRUE(collector.sources == want);
}

TEST(Goal, VisitsInDocumentOrder) {
  Trace trace;
  mixed().accept(trace);
  EXPECT_EQ(trace.order, std::string("h1 img p code:py img "));
}

TEST(Goal, SingleNodeAcceptsAVisitor) {
  const Paragraph paragraph("solo");
  const Node& node = paragraph;
  Trace trace;
  node.accept(trace);
  EXPECT_EQ(trace.order, std::string("p "));
}

TEST(Goal, EveryVisitorMustHandleEveryNode) {
  // Pure virtual visit functions turn "a new node type" into a compile error in every visitor,
  // instead of the silent skip the dynamic_cast chains had.
  EXPECT_TRUE(std::is_abstract<NodeVisitor>::value);
  EXPECT_TRUE(std::has_virtual_destructor<NodeVisitor>::value);
  EXPECT_TRUE(std::is_abstract<Node>::value);
}
