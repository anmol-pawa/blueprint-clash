#include <memory>
#include <string>
#include "bp_test.h"
#include "doc.h"

namespace {
Document sample() {
  Document doc;
  doc.add(std::make_unique<Heading>(2, "Getting started"));
  doc.add(std::make_unique<Paragraph>("Install the tool first."));
  doc.add(std::make_unique<Image>("setup screen", "img/setup.png"));
  doc.add(std::make_unique<CodeBlock>("cpp", "int main() { return 0; }"));
  return doc;
}
}  // namespace

TEST(Markdown, RendersEveryNodeKind) {
  const std::string want =
      "## Getting started\n\n"
      "Install the tool first.\n\n"
      "![setup screen](img/setup.png)\n\n"
      "```cpp\nint main() { return 0; }\n```\n\n";
  EXPECT_EQ(toMarkdown(sample()), want);
}

TEST(Markdown, HeadingLevelIsClamped) {
  Document doc;
  doc.add(std::make_unique<Heading>(9, "Deep"));
  doc.add(std::make_unique<Heading>(0, "Top"));
  EXPECT_EQ(toMarkdown(doc), std::string("###### Deep\n\n# Top\n\n"));
  EXPECT_EQ(toHtml(doc), std::string("<h6>Deep</h6>\n<h1>Top</h1>\n"));
}

TEST(Html, RendersEveryNodeKind) {
  const std::string want =
      "<h2>Getting started</h2>\n"
      "<p>Install the tool first.</p>\n"
      "<img src=\"img/setup.png\" alt=\"setup screen\">\n"
      "<pre><code class=\"language-cpp\">int main() { return 0; }</code></pre>\n";
  EXPECT_EQ(toHtml(sample()), want);
}

TEST(Html, EscapesText) {
  Document doc;
  doc.add(std::make_unique<Heading>(1, "Tom & Jerry"));
  doc.add(std::make_unique<Paragraph>("Use <b> for \"bold\"."));
  doc.add(std::make_unique<Image>("a<b", "x.png?a=1&b=2"));
  doc.add(std::make_unique<CodeBlock>("c++", "if (a < b && c > d) {}"));
  const std::string want =
      "<h1>Tom &amp; Jerry</h1>\n"
      "<p>Use &lt;b&gt; for &quot;bold&quot;.</p>\n"
      "<img src=\"x.png?a=1&amp;b=2\" alt=\"a&lt;b\">\n"
      "<pre><code class=\"language-c++\">if (a &lt; b &amp;&amp; c &gt; d) {}</code></pre>\n";
  EXPECT_EQ(toHtml(doc), want);
}

TEST(Words, CountsProseOnly) {
  EXPECT_EQ(wordCount(sample()), 6);
}

TEST(Words, CollapsesWhitespace) {
  Document doc;
  doc.add(std::make_unique<Paragraph>("  one\ttwo \n three  "));
  doc.add(std::make_unique<Paragraph>(""));
  doc.add(std::make_unique<Heading>(3, "four"));
  EXPECT_EQ(wordCount(doc), 4);
}

TEST(Document, EmptyRendersNothing) {
  const Document doc;
  EXPECT_EQ(toMarkdown(doc), std::string(""));
  EXPECT_EQ(toHtml(doc), std::string(""));
  EXPECT_EQ(wordCount(doc), 0);
}
