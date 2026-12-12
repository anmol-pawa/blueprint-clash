# Raw-new canvas

A drawing tool keeps its shapes in a `Canvas` that holds `Shape*` and promises, in a comment, to own them. The destructor and `load` delete carefully. The rest does not: `remove` and `replace` drop pointers without deleting them, and nothing stops someone copying a `Canvas`, after which two destructors delete the same shapes. `makeShape` returns a raw pointer with a comment asking the caller to remember. Senior Review flags every raw `new`.

**Your goal:** make the types say who owns what. The hidden goal tests use this interface:

```cpp
std::unique_ptr<Shape> makeShape(const std::string& spec);   // empty on a bad spec

class Canvas {                                   // move-only: copies deleted, moves defaulted
 public:
  bool add(std::unique_ptr<Shape> shape);        // false when empty
  bool load(const std::vector<std::string>& specs);   // still all or nothing
  void remove(std::size_t index);
  bool replace(std::size_t index, std::unique_ptr<Shape> shape);
  std::unique_ptr<Shape> take(std::size_t index);     // new: hand a shape back
  void bringToFront(std::size_t index);
  void clear();
  std::size_t size() const;
  long long totalArea() const;
  std::string describe() const;
};
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green: spec parsing, draw order, all-or-nothing `load`, in-place `replace` and `bringToFront`.
- Keep the file name `canvas.h` and the `Shape`, `Rect`, `Square` and `Label` classes.
- Hidden goal tests add a test-only shape that counts its live instances, then check that destroying, clearing, `remove` and `replace` (including a failed `replace`) free exactly what they drop, that `Canvas` cannot be copied but moves cheaply, and that `take` gives the caller sole ownership.
- You are scored on the suite staying green, the goal tests, the `raw-new` findings removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
