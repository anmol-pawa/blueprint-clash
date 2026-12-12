#include <string>
#include <vector>
#include "bp_test.h"
#include "canvas.h"

TEST(Canvas, AddsShapesInOrder) {
  Canvas canvas;
  EXPECT_TRUE(canvas.add(makeShape("rect 3 4")));
  EXPECT_TRUE(canvas.add(makeShape("square 2")));
  EXPECT_TRUE(canvas.add(makeShape("label hi")));
  EXPECT_EQ(canvas.size(), static_cast<std::size_t>(3));
  EXPECT_EQ(canvas.describe(), std::string("rect 3x4; square 2; label 'hi'"));
  EXPECT_EQ(canvas.totalArea(), 16LL);
}

TEST(Canvas, RejectsBadSpecs) {
  Canvas canvas;
  EXPECT_FALSE(canvas.add(makeShape("hexagon 3")));
  EXPECT_FALSE(canvas.add(makeShape("rect 0 4")));
  EXPECT_FALSE(canvas.add(makeShape("square")));
  EXPECT_EQ(canvas.size(), static_cast<std::size_t>(0));
  EXPECT_EQ(canvas.describe(), std::string(""));
}

TEST(Load, AllOrNothing) {
  Canvas canvas;
  canvas.add(makeShape("square 1"));
  EXPECT_FALSE(canvas.load({"square 2", "rect 2 3", "rect 2 x"}));
  EXPECT_EQ(canvas.describe(), std::string("square 1"));
  EXPECT_TRUE(canvas.load({"square 2", "rect 2 3"}));
  EXPECT_EQ(canvas.describe(), std::string("square 1; square 2; rect 2x3"));
  EXPECT_EQ(canvas.totalArea(), 11LL);
}

TEST(Canvas, RemoveKeepsOrder) {
  Canvas canvas;
  canvas.load({"square 1", "square 2", "square 3", "square 4"});
  canvas.remove(0);
  EXPECT_EQ(canvas.describe(), std::string("square 2; square 3; square 4"));
  canvas.remove(7);
  EXPECT_EQ(canvas.size(), static_cast<std::size_t>(3));
  canvas.remove(1);
  EXPECT_EQ(canvas.describe(), std::string("square 2; square 4"));
}

TEST(Canvas, ReplaceSwapsInPlace) {
  Canvas canvas;
  canvas.load({"square 1", "square 2"});
  EXPECT_TRUE(canvas.replace(1, makeShape("label top")));
  EXPECT_EQ(canvas.describe(), std::string("square 1; label 'top'"));
  EXPECT_FALSE(canvas.replace(5, makeShape("square 9")));
  EXPECT_FALSE(canvas.replace(0, makeShape("bogus")));
  EXPECT_EQ(canvas.describe(), std::string("square 1; label 'top'"));
  EXPECT_EQ(canvas.totalArea(), 1LL);
}

TEST(Canvas, BringToFrontMovesToTheEnd) {
  Canvas canvas;
  canvas.load({"square 1", "square 2", "square 3"});
  canvas.bringToFront(0);
  EXPECT_EQ(canvas.describe(), std::string("square 2; square 3; square 1"));
  canvas.bringToFront(2);
  EXPECT_EQ(canvas.describe(), std::string("square 2; square 3; square 1"));
  canvas.bringToFront(9);
  EXPECT_EQ(canvas.size(), static_cast<std::size_t>(3));
}

TEST(Canvas, ClearEmptiesIt) {
  Canvas canvas;
  canvas.load({"rect 2 2", "label x"});
  canvas.clear();
  EXPECT_EQ(canvas.size(), static_cast<std::size_t>(0));
  EXPECT_EQ(canvas.totalArea(), 0LL);
  EXPECT_TRUE(canvas.add(makeShape("square 5")));
  EXPECT_EQ(canvas.totalArea(), 25LL);
}
