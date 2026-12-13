#include <initializer_list>
#include <string>
#include "bp_test.h"
#include "article.h"

namespace {
// Runs a script of console lines and returns one character per line: 'y' when accepted, 'n' when refused.
std::string run(Article& article, std::initializer_list<const char*> lines) {
  std::string out;
  for (const char* line : lines) out += applyLine(article, line) ? 'y' : 'n';
  return out;
}
}  // namespace

TEST(Draft, EditThenSubmit) {
  Article a("Launch notes");
  EXPECT_EQ(a.status(), std::string("draft"));
  EXPECT_EQ(run(a, {"submit", "edit ", "edit First cut", "edit Second cut", "submit"}), std::string("nnyyy"));
  EXPECT_EQ(a.status(), std::string("in review"));
  EXPECT_EQ(a.content().body, std::string("Second cut"));
  EXPECT_EQ(a.content().revisions, 2);
  EXPECT_EQ(run(a, {"edit Sneaky change", "submit", "publish"}), std::string("nnn"));
  EXPECT_EQ(a.content().body, std::string("Second cut"));
}

TEST(Review, ApproveKeepsTheNote) {
  Article a("Launch notes");
  run(a, {"edit Body", "submit"});
  EXPECT_TRUE(applyLine(a, "approve ship it"));
  EXPECT_EQ(a.status(), std::string("approved"));
  EXPECT_EQ(a.content().note, std::string("ship it"));
  EXPECT_FALSE(applyLine(a, "approve again"));
}

TEST(Review, RejectNeedsANote) {
  Article a("Launch notes");
  run(a, {"edit Body", "submit"});
  EXPECT_FALSE(applyLine(a, "reject"));
  EXPECT_EQ(a.status(), std::string("in review"));
  EXPECT_TRUE(applyLine(a, "reject too long"));
  EXPECT_EQ(a.status(), std::string("draft"));
  EXPECT_EQ(a.content().note, std::string("too long"));
  EXPECT_EQ(run(a, {"edit Shorter", "submit", "approve"}), std::string("yyy"));
  EXPECT_EQ(a.content().note, std::string(""));
}

TEST(Publish, NowAndUnpublish) {
  Article a("Launch notes");
  EXPECT_FALSE(applyLine(a, "publish"));
  run(a, {"edit Body", "submit", "approve"});
  EXPECT_EQ(run(a, {"publish", "publish", "edit Live fix"}), std::string("ynn"));
  EXPECT_EQ(a.status(), std::string("published"));
  EXPECT_TRUE(applyLine(a, "unpublish"));
  EXPECT_EQ(a.status(), std::string("draft"));
  EXPECT_EQ(run(a, {"unpublish", "edit Live fix"}), std::string("ny"));
}

TEST(Schedule, GoesLiveWhenTimeComes) {
  Article a("Launch notes");
  run(a, {"edit Body", "submit", "approve", "tick 50"});
  EXPECT_EQ(run(a, {"schedule 50", "schedule soon", "schedule 120"}), std::string("nny"));
  EXPECT_EQ(a.status(), std::string("scheduled"));
  EXPECT_EQ(run(a, {"publish", "schedule 130", "tick 119"}), std::string("nny"));
  EXPECT_EQ(a.status(), std::string("scheduled"));
  EXPECT_TRUE(applyLine(a, "tick 120"));
  EXPECT_EQ(a.status(), std::string("published"));
  EXPECT_TRUE(applyLine(a, "tick 10"));
  EXPECT_EQ(a.status(), std::string("published"));
}

TEST(Schedule, UnpublishCancelsTheSchedule) {
  Article a("Launch notes");
  run(a, {"edit Body", "submit", "approve", "schedule 100"});
  EXPECT_TRUE(applyLine(a, "unpublish"));
  EXPECT_EQ(a.status(), std::string("approved"));
  applyLine(a, "tick 200");
  EXPECT_EQ(a.status(), std::string("approved"));
  EXPECT_TRUE(applyLine(a, "publish"));
  EXPECT_EQ(a.status(), std::string("published"));
}

TEST(Archive, IsFinalAndNotFromReviewOrSchedule) {
  Article a("Launch notes");
  run(a, {"edit Body", "submit"});
  EXPECT_FALSE(applyLine(a, "archive"));
  run(a, {"approve", "schedule 10"});
  EXPECT_FALSE(applyLine(a, "archive"));
  run(a, {"tick 10"});
  EXPECT_EQ(a.status(), std::string("published"));
  EXPECT_TRUE(applyLine(a, "archive"));
  EXPECT_EQ(a.status(), std::string("archived"));
  EXPECT_EQ(run(a, {"edit x", "submit", "unpublish", "archive", "publish"}), std::string("nnnnn"));
  Article b("Scrap");
  EXPECT_TRUE(applyLine(b, "archive"));
  EXPECT_EQ(b.status(), std::string("archived"));
}

TEST(Console, RejectsUnknownAndMalformedLines) {
  Article a("Launch notes");
  EXPECT_EQ(run(a, {"", "delete", "tick", "tick -5", "tick 12x", "Edit Body"}), std::string("nnnnnn"));
  EXPECT_EQ(a.status(), std::string("draft"));
  EXPECT_EQ(a.content().title, std::string("Launch notes"));
}
