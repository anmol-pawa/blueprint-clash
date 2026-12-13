#pragma once
#include <memory>
#include <string>
#include <utility>
#include <vector>

// What every stage may read or change. The stage objects own the rules; this owns the data.
struct ArticleData {
  std::string title;
  std::string body;
  std::string note;
  int revisions = 0;
  long long now = 0;
  long long publishAt = 0;
};

// One object per stage (State pattern). An action a stage does not override is refused, so a new stage only
// lists what it allows, and an illegal combination of flags can no longer be represented.
class Stage {
 public:
  using Next = std::unique_ptr<Stage>;  // the stage to move to; empty means "refused here"
  virtual ~Stage() = default;
  virtual std::string name() const = 0;
  virtual std::vector<std::string> actions() const = 0;
  virtual Next edit(ArticleData&, const std::string&) const { return nullptr; }
  virtual Next submit(ArticleData&) const { return nullptr; }
  virtual Next approve(ArticleData&, const std::string&) const { return nullptr; }
  virtual Next reject(ArticleData&, const std::string&) const { return nullptr; }
  virtual Next publishNow(ArticleData&) const { return nullptr; }
  virtual Next schedule(ArticleData&, long long) const { return nullptr; }
  virtual Next timePassed(ArticleData&) const { return nullptr; }
  virtual Next unpublish(ArticleData&) const { return nullptr; }
  virtual Next archive(ArticleData&) const { return nullptr; }
};

class DraftStage final : public Stage {
 public:
  std::string name() const override { return "draft"; }
  std::vector<std::string> actions() const override { return {"edit", "submit", "archive"}; }
  Next edit(ArticleData& data, const std::string& body) const override;
  Next submit(ArticleData& data) const override;
  Next archive(ArticleData& data) const override;
};

class InReviewStage final : public Stage {
 public:
  std::string name() const override { return "in review"; }
  std::vector<std::string> actions() const override { return {"approve", "reject"}; }
  Next approve(ArticleData& data, const std::string& note) const override;
  Next reject(ArticleData& data, const std::string& note) const override;
};

class ApprovedStage final : public Stage {
 public:
  std::string name() const override { return "approved"; }
  std::vector<std::string> actions() const override { return {"publish", "schedule", "archive"}; }
  Next publishNow(ArticleData& data) const override;
  Next schedule(ArticleData& data, long long at) const override;
  Next archive(ArticleData& data) const override;
};

class ScheduledStage final : public Stage {
 public:
  std::string name() const override { return "scheduled"; }
  std::vector<std::string> actions() const override { return {"unpublish"}; }
  Next timePassed(ArticleData& data) const override;
  Next unpublish(ArticleData& data) const override;
};

class PublishedStage final : public Stage {
 public:
  std::string name() const override { return "published"; }
  std::vector<std::string> actions() const override { return {"unpublish", "archive"}; }
  Next unpublish(ArticleData& data) const override;
  Next archive(ArticleData& data) const override;
};

class ArchivedStage final : public Stage {
 public:
  std::string name() const override { return "archived"; }
  std::vector<std::string> actions() const override { return {}; }
};

inline Stage::Next DraftStage::edit(ArticleData& data, const std::string& body) const {
  if (body.empty()) return nullptr;
  data.body = body;
  ++data.revisions;
  return std::make_unique<DraftStage>();
}
inline Stage::Next DraftStage::submit(ArticleData& data) const {
  if (data.body.empty()) return nullptr;
  return std::make_unique<InReviewStage>();
}
inline Stage::Next DraftStage::archive(ArticleData&) const { return std::make_unique<ArchivedStage>(); }

inline Stage::Next InReviewStage::approve(ArticleData& data, const std::string& note) const {
  data.note = note;
  return std::make_unique<ApprovedStage>();
}
inline Stage::Next InReviewStage::reject(ArticleData& data, const std::string& note) const {
  if (note.empty()) return nullptr;
  data.note = note;
  return std::make_unique<DraftStage>();
}

inline Stage::Next ApprovedStage::publishNow(ArticleData&) const { return std::make_unique<PublishedStage>(); }
inline Stage::Next ApprovedStage::schedule(ArticleData& data, long long at) const {
  if (at <= data.now) return nullptr;
  data.publishAt = at;
  return std::make_unique<ScheduledStage>();
}
inline Stage::Next ApprovedStage::archive(ArticleData&) const { return std::make_unique<ArchivedStage>(); }

inline Stage::Next ScheduledStage::timePassed(ArticleData& data) const {
  if (data.now < data.publishAt) return nullptr;
  return std::make_unique<PublishedStage>();
}
// Unpublishing always sends the article back to draft, wherever it was.
inline Stage::Next ScheduledStage::unpublish(ArticleData&) const { return std::make_unique<DraftStage>(); }

inline Stage::Next PublishedStage::unpublish(ArticleData&) const { return std::make_unique<DraftStage>(); }
inline Stage::Next PublishedStage::archive(ArticleData&) const { return std::make_unique<ArchivedStage>(); }

// Swaps in the next stage when the current one allowed the action.
inline bool advance(std::unique_ptr<Stage>& stage, Stage::Next next) {
  if (!next) return false;
  stage = std::move(next);
  return true;
}

class Article {
 public:
  explicit Article(std::string title) : stage_(std::make_unique<DraftStage>()) { data_.title = std::move(title); }

  bool edit(const std::string& body) { return advance(stage_, stage_->edit(data_, body)); }
  bool submit() { return advance(stage_, stage_->submit(data_)); }
  bool approve(const std::string& note = "") { return advance(stage_, stage_->approve(data_, note)); }
  bool reject(const std::string& note) { return advance(stage_, stage_->reject(data_, note)); }
  bool publishNow() { return advance(stage_, stage_->publishNow(data_)); }
  bool schedule(long long at) { return advance(stage_, stage_->schedule(data_, at)); }
  bool unpublish() { return advance(stage_, stage_->unpublish(data_)); }
  bool archive() { return advance(stage_, stage_->archive(data_)); }

  // Time only moves forward. A scheduled article goes live once its time has come.
  void tick(long long now) {
    if (now > data_.now) data_.now = now;
    advance(stage_, stage_->timePassed(data_));
  }

  std::string status() const { return stage_->name(); }
  std::vector<std::string> actions() const { return stage_->actions(); }
  const ArticleData& content() const { return data_; }

 private:
  ArticleData data_;
  std::unique_ptr<Stage> stage_;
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
  if (verb == "approve") return article.approve(rest);
  if (verb == "reject") return article.reject(rest);
  if (verb == "publish") return article.publishNow();
  if (verb == "unpublish") return article.unpublish();
  if (verb == "archive") return article.archive();
  long long time = 0;
  if (verb == "schedule") return parseConsoleTime(rest, time) && article.schedule(time);
  if (verb == "tick" && parseConsoleTime(rest, time)) {
    article.tick(time);
    return true;
  }
  return false;
}
