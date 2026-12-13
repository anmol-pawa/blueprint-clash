#include <string>
#include <type_traits>
#include <utility>
#include <vector>
#include "bp_test.h"
#include "article.h"

namespace {
// Detects whether a call compiles, so a test can check that a flag-taking signature is gone.
template <class T, class = void>
struct HasReviewFlag : std::false_type {};
template <class T>
struct HasReviewFlag<T, std::void_t<decltype(std::declval<T&>().review(true, std::string()))>> : std::true_type {};

template <class T, class = void>
struct HasPublishFlag : std::false_type {};
template <class T>
struct HasPublishFlag<T, std::void_t<decltype(std::declval<T&>().publish(true, 0LL))>> : std::true_type {};

template <class T, class = void>
struct HasWithdrawFlag : std::false_type {};
template <class T>
struct HasWithdrawFlag<T, std::void_t<decltype(std::declval<T&>().withdraw(true))>> : std::true_type {};

using Actions = std::vector<std::string>;
}  // namespace

TEST(Goal, NoFlagArguments) {
  EXPECT_FALSE(HasReviewFlag<Article>::value);
  EXPECT_FALSE(HasPublishFlag<Article>::value);
  EXPECT_FALSE(HasWithdrawFlag<Article>::value);
}

TEST(Goal, NamedReviewTransitions) {
  Article a("Goal");
  a.edit("Body");
  a.submit();
  EXPECT_FALSE(a.reject(""));
  EXPECT_TRUE(a.reject("needs a chart"));
  EXPECT_EQ(a.status(), std::string("draft"));
  a.submit();
  EXPECT_TRUE(a.approve("fine"));
  EXPECT_EQ(a.status(), std::string("approved"));
  EXPECT_EQ(a.content().note, std::string("fine"));
}

TEST(Goal, NamedPublishTransitions) {
  Article a("Goal");
  a.edit("Body");
  a.submit();
  a.approve("");
  a.tick(30);
  EXPECT_FALSE(a.schedule(30));
  EXPECT_TRUE(a.schedule(40));
  EXPECT_FALSE(a.publishNow());
  EXPECT_FALSE(a.archive());
  EXPECT_TRUE(a.unpublish());
  EXPECT_TRUE(a.publishNow());
  EXPECT_TRUE(a.unpublish());
  EXPECT_EQ(a.status(), std::string("draft"));
  EXPECT_TRUE(a.archive());
  EXPECT_FALSE(a.unpublish());
}

TEST(Goal, EachStageListsItsActions) {
  Article a("Goal");
  EXPECT_EQ(a.actions(), (Actions{"edit", "submit", "archive"}));
  a.edit("Body");
  a.submit();
  EXPECT_EQ(a.actions(), (Actions{"approve", "reject"}));
  a.approve("");
  EXPECT_EQ(a.actions(), (Actions{"publish", "schedule", "archive"}));
  a.schedule(5);
  EXPECT_EQ(a.actions(), (Actions{"unpublish"}));
  a.tick(5);
  EXPECT_EQ(a.actions(), (Actions{"unpublish", "archive"}));
  a.archive();
  EXPECT_EQ(a.actions(), Actions{});
}

TEST(Goal, ListedActionsAreExactlyTheAcceptedOnes) {
  // Walk every stage and try every console verb: an action is accepted if and only if the stage lists it.
  const std::vector<std::string> verbs = {"edit", "submit", "approve", "reject", "publish", "schedule", "unpublish", "archive"};
  const std::vector<std::vector<std::string>> setups = {
      {"edit B"}, {"edit B", "submit"}, {"edit B", "submit", "approve"}, {"edit B", "submit", "approve", "schedule 9"},
      {"edit B", "submit", "approve", "publish"}, {"archive"}};
  for (const auto& setup : setups) {
    for (const auto& verb : verbs) {
      Article a("Walk");
      for (const auto& line : setup) applyLine(a, line);
      const Actions listed = a.actions();
      bool isListed = false;
      for (const auto& action : listed) isListed = isListed || action == verb;
      const std::string line = verb == "schedule" ? "schedule 99" : verb == "edit" || verb == "reject" ? verb + " x" : verb;
      EXPECT_EQ(applyLine(a, line), isListed);
    }
  }
}
