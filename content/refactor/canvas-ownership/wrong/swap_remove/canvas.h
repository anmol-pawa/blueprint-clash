#pragma once
#include <algorithm>
#include <cstddef>
#include <memory>
#include <sstream>
#include <string>
#include <vector>

class Shape {
 public:
  virtual ~Shape() = default;
  virtual long long area() const = 0;
  virtual std::string describe() const = 0;
};

class Rect : public Shape {
 public:
  Rect(int width, int height) : width_(width), height_(height) {}
  long long area() const override { return 1LL * width_ * height_; }
  std::string describe() const override { return "rect " + std::to_string(width_) + "x" + std::to_string(height_); }

 private:
  int width_;
  int height_;
};

class Square : public Shape {
 public:
  explicit Square(int side) : side_(side) {}
  long long area() const override { return 1LL * side_ * side_; }
  std::string describe() const override { return "square " + std::to_string(side_); }

 private:
  int side_;
};

class Label : public Shape {
 public:
  explicit Label(std::string text) : text_(std::move(text)) {}
  long long area() const override { return 0; }
  std::string describe() const override { return "label '" + text_ + "'"; }

 private:
  std::string text_;
};

// Parses "rect 3 4", "square 2" or "label hello". Returns an empty pointer for anything else.
// The return type says who owns the shape: whoever holds the unique_ptr.
inline std::unique_ptr<Shape> makeShape(const std::string& spec) {
  std::istringstream in(spec);
  std::string kind;
  in >> kind;
  if (kind == "rect") {
    int width = 0;
    int height = 0;
    if (in >> width >> height && width > 0 && height > 0) return std::make_unique<Rect>(width, height);
    return nullptr;
  }
  if (kind == "square") {
    int side = 0;
    if (in >> side && side > 0) return std::make_unique<Square>(side);
    return nullptr;
  }
  if (kind == "label") {
    std::string text;
    if (in >> text) return std::make_unique<Label>(text);
    return nullptr;
  }
  return nullptr;
}

// Owns its shapes through unique_ptr: no destructor to write, and moves transfer every shape.
// Copies are deleted by hand. The compiler would refuse to instantiate them anyway, but
// std::vector does not constrain its copy constructor, so without these lines
// std::is_copy_constructible<Canvas> would still claim a copy is possible.
class Canvas {
 public:
  Canvas() = default;
  Canvas(const Canvas&) = delete;
  Canvas& operator=(const Canvas&) = delete;
  Canvas(Canvas&&) noexcept = default;
  Canvas& operator=(Canvas&&) noexcept = default;
  ~Canvas() = default;

  // Returns false when `shape` is empty. A shape passed in is owned here from now on.
  bool add(std::unique_ptr<Shape> shape) {
    if (!shape) return false;
    shapes_.push_back(std::move(shape));
    return true;
  }

  // All or nothing: shapes parsed before a bad spec are freed when `parsed` goes out of scope.
  bool load(const std::vector<std::string>& specs) {
    std::vector<std::unique_ptr<Shape>> parsed;
    for (const auto& spec : specs) {
      auto shape = makeShape(spec);
      if (!shape) return false;
      parsed.push_back(std::move(shape));
    }
    for (auto& shape : parsed) shapes_.push_back(std::move(shape));
    return true;
  }

  // O(1) removal: move the last shape into the hole instead of shifting everything after it.
  void remove(std::size_t index) {
    if (index >= shapes_.size()) return;
    shapes_[index] = std::move(shapes_.back());
    shapes_.pop_back();
  }

  // On failure `shape` is still freed: it was moved into the parameter, which dies here.
  bool replace(std::size_t index, std::unique_ptr<Shape> shape) {
    if (index >= shapes_.size() || !shape) return false;
    shapes_[index] = std::move(shape);
    return true;
  }

  // Hands one shape back to the caller, who owns it from now on. Empty when the index is out of range.
  std::unique_ptr<Shape> take(std::size_t index) {
    if (index >= shapes_.size()) return nullptr;
    auto shape = std::move(shapes_[index]);
    shapes_.erase(shapes_.begin() + static_cast<std::ptrdiff_t>(index));
    return shape;
  }

  // Moves one shape to the end of the draw order (drawn last, so on top).
  void bringToFront(std::size_t index) {
    if (index >= shapes_.size()) return;
    const auto first = shapes_.begin() + static_cast<std::ptrdiff_t>(index);
    std::rotate(first, first + 1, shapes_.end());
  }

  void clear() { shapes_.clear(); }

  std::size_t size() const { return shapes_.size(); }

  long long totalArea() const {
    long long total = 0;
    for (const auto& shape : shapes_) total += shape->area();
    return total;
  }

  std::string describe() const {
    std::string out;
    for (const auto& shape : shapes_) {
      if (!out.empty()) out += "; ";
      out += shape->describe();
    }
    return out;
  }

 private:
  std::vector<std::unique_ptr<Shape>> shapes_;
};
