# Flag-driven workflow

A small CMS moves each article through draft, review, approval and publication. Its `Article` class (and the console function `applyLine` that maps typed commands onto it) grew by adding a boolean whenever a new case appeared: `review(bool approve, note)`, `publish(bool scheduled, at)` and `withdraw(bool archive)` each do two different jobs chosen by the caller, and the stage itself is five booleans (`inReview_`, `approved_`, `scheduled_`, `published_`, `archived_`) that every method re-checks in a slightly different order. It works today. Senior Review flags every `bool` parameter.

**Your goal:** give every move a name and every stage an object. The hidden goal tests use this interface:

```cpp
struct ArticleData { std::string title, body, note; int revisions; /* add what you need */ };

class Article {
 public:
  explicit Article(std::string title);
  bool edit(const std::string& body);
  bool submit();
  bool approve(const std::string& note = "");
  bool reject(const std::string& note);       // a rejection still needs a note
  bool publishNow();
  bool schedule(long long at);                // must be after the current time
  void tick(long long now);
  bool unpublish();                           // published -> draft, scheduled -> approved
  bool archive();
  std::string status() const;
  std::vector<std::string> actions() const;   // new: the actions this stage allows, in a fixed order
  const ArticleData& content() const;
};

bool applyLine(Article& article, const std::string& line);   // console front door, same verbs as today
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green. It drives the article only through `applyLine` and `content()`, so the console verbs and every refusal must keep working.
- Keep the file name `article.h`.
- Hidden goal tests check that the flag-taking signatures are gone (a detection trait, not just a rename), exercise the named transitions directly, and walk every stage trying every console verb: an action must be accepted exactly when `actions()` lists it.
- `actions()` orders: draft `edit, submit, archive`; in review `approve, reject`; approved `publish, schedule, archive`; scheduled `unpublish`; published `unpublish, archive`; archived none.
- You are scored on the suite staying green, the goal tests, the `boolean-flag-param` findings removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
