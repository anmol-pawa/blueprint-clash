#pragma once
#include <cstddef>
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

// Parses "rect 3 4", "square 2" or "label hello". Returns nullptr for anything else.
// The caller owns the result and must delete it (or hand it to a Canvas).
inline Shape* makeShape(const std::string& spec) {
  std::istringstream in(spec);
  std::string kind;
  in >> kind;
  if (kind == "rect") {
    int width = 0;
    int height = 0;
    if (in >> width >> height && width > 0 && height > 0) return new Rect(width, height);
    return nullptr;
  }
  if (kind == "square") {
    int side = 0;
    if (in >> side && side > 0) return new Square(side);
    return nullptr;
  }
  if (kind == "label") {
    std::string text;
    if (in >> text) return new Label(text);
    return nullptr;
  }
  return nullptr;
}

// Owns its shapes: every pointer in shapes_ was handed over by add(), load() or replace().
class Canvas {
 public:
  ~Canvas() { clear(); }

  // Takes ownership of `shape`. Returns false (and ignores it) when it is null.
  bool add(Shape* shape) {
    if (shape == nullptr) return false;
    shapes_.push_back(shape);
    return true;
  }

  // All or nothing: on the first bad spec the canvas is left exactly as it was.
  bool load(const std::vector<std::string>& specs) {
    std::vector<Shape*> parsed;
    for (const auto& spec : specs) {
      Shape* shape = makeShape(spec);
      if (shape == nullptr) {
        for (Shape* done : parsed) delete done;
        return false;
      }
      parsed.push_back(shape);
    }
    shapes_.insert(shapes_.end(), parsed.begin(), parsed.end());
    return true;
  }

  void remove(std::size_t index) {
    if (index >= shapes_.size()) return;
    shapes_.erase(shapes_.begin() + static_cast<std::ptrdiff_t>(index));
  }

  bool replace(std::size_t index, Shape* shape) {
    if (index >= shapes_.size() || shape == nullptr) return false;
    shapes_[index] = shape;
    return true;
  }

  // Moves one shape to the end of the draw order (drawn last, so on top).
  void bringToFront(std::size_t index) {
    if (index >= shapes_.size()) return;
    Shape* shape = shapes_[index];
    shapes_.erase(shapes_.begin() + static_cast<std::ptrdiff_t>(index));
    shapes_.push_back(shape);
  }

  void clear() {
    for (Shape* shape : shapes_) delete shape;
    shapes_.clear();
  }

  std::size_t size() const { return shapes_.size(); }

  long long totalArea() const {
    long long total = 0;
    for (const Shape* shape : shapes_) total += shape->area();
    return total;
  }

  std::string describe() const {
    std::string out;
    for (const Shape* shape : shapes_) {
      if (!out.empty()) out += "; ";
      out += shape->describe();
    }
    return out;
  }

 private:
  std::vector<Shape*> shapes_;
};
