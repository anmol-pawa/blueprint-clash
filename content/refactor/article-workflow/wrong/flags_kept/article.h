#pragma once
#include <string>
#include <utility>
#include <vector>

// An article moves draft -> in review -> approved -> published (now, or at a scheduled time) and can be archived.
// The stage is spread over five booleans; only some combinations are legal, and every method re-derives which one
// it is in. The flag parameters pick between two behaviours each.
// What an article holds besides its stage.
struct ArticleData {
  std::string title;
  std::string body;
  std::string note;
  int revisions = 0;
};

class Article {
 public:
  explicit Article(std::string title) { data_.title = std::move(title); }

  bool edit(const std::string& body) {
    if (archived_ || inReview_ || approved_ || scheduled_ || published_) return false;
    if (body.empty()) return false;
    data_.body = body;
    ++data_.revisions;
    return true;
  }

  bool submit() {
    if (archived_ || inReview_ || approved_ || scheduled_ || published_) return false;
    if (data_.body.empty()) return false;
    inReview_ = true;
    return true;
  }

  // approve == true: the article is approved; false: it goes back to draft and a rejection needs a note.
  bool review(bool approve, const std::string& note) {
    if (!inReview_) return false;
    if (!approve && note.empty()) return false;
    inReview_ = false;
    approved_ = approve;
    data_.note = note;
    return true;
  }

  // scheduled == false: publish now; true: publish at `at`, which must be in the future.
  bool publish(bool scheduled, long long at) {
    if (!approved_ || scheduled_ || published_ || archived_) return false;
    if (scheduled) {
      if (at <= now_) return false;
      scheduled_ = true;
      publishAt_ = at;
      return true;
    }
    approved_ = false;
    published_ = true;
    return true;
  }

  // Time only moves forward. A scheduled article goes live once its time has come.
  void tick(long long now) {
    if (now > now_) now_ = now;
    if (scheduled_ && now_ >= publishAt_) {
      scheduled_ = false;
      approved_ = false;
      published_ = true;
    }
  }

  // archive == false: unpublish (published -> draft, scheduled -> approved).
  // archive == true: archive a draft, an approved or a published article; archiving is final.
  bool withdraw(bool archive) {
    if (archived_) return false;
    if (archive) {
      if (inReview_ || scheduled_) return false;
      approved_ = false;
      published_ = false;
      archived_ = true;
      return true;
    }
    if (scheduled_) {
      scheduled_ = false;
      return true;
    }
    if (published_) {
      published_ = false;
      return true;
    }
    return false;
  }

  // Named entry points, so callers no longer have to pass a bare `true` or `false`.
  bool approve(const std::string& note = "") { return review(true, note); }
  bool reject(const std::string& note) { return review(false, note); }
  bool publishNow() { return publish(false, 0); }
  bool schedule(long long at) { return publish(true, at); }
  bool unpublish() { return withdraw(false); }
  bool archive() { return withdraw(true); }

  std::vector<std::string> actions() const {
    if (archived_) return {};
    if (published_) return {"unpublish", "archive"};
    if (scheduled_) return {"unpublish"};
    if (approved_) return {"publish", "schedule", "archive"};
    if (inReview_) return {"approve", "reject"};
    return {"edit", "submit", "archive"};
  }

  std::string status() const {
    if (archived_) return "archived";
    if (published_) return "published";
    if (scheduled_) return "scheduled";
    if (approved_) return "approved";
    if (inReview_) return "in review";
    return "draft";
  }

  const ArticleData& content() const { return data_; }

 private:
  bool inReview_ = false;
  bool approved_ = false;
  bool scheduled_ = false;
  bool published_ = false;
  bool archived_ = false;
  long long publishAt_ = 0;
  long long now_ = 0;
  ArticleData data_;
};

// Times are plain non-negative integers of at most 15 digits.
inline bool parseConsoleTime(const std::string& text, long long& out) {
  if (text.empty() || text.size() > 15) return false;
  long long value = 0;
  for (const char c : text) {
    if (c < '0' || c > '9') return false;
    value = value * 10 + (c - '0');
  }
  out = value;
  return true;
}

// Console front door: "edit <text>", "submit", "approve", "reject <note>", "publish", "schedule <time>",
// "tick <time>", "unpublish", "archive". Returns false when the action is refused or the line is malformed.
inline bool applyLine(Article& article, const std::string& line) {
  const std::size_t space = line.find(' ');
  const std::string verb = line.substr(0, space);
  const std::string rest = space == std::string::npos ? "" : line.substr(space + 1);
  if (verb == "edit") return article.edit(rest);
  if (verb == "submit") return article.submit();
  if (verb == "approve") return article.review(true, rest);
  if (verb == "reject") return article.review(false, rest);
  if (verb == "publish") return article.publish(false, 0);
  if (verb == "schedule" || verb == "tick") {
    long long time = 0;
    if (!parseConsoleTime(rest, time)) return false;
    if (verb == "schedule") return article.publish(true, time);
    article.tick(time);
    return true;
  }
  if (verb == "unpublish") return article.withdraw(false);
  if (verb == "archive") return article.withdraw(true);
  return false;
}
