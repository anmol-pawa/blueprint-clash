#include <string>
#include <type_traits>
#include <vector>
#include "bp_test.h"
#include "reports.h"

namespace {
// The warehouse's format, written only as the three hooks. Filtering, sorting and totals must come free.
class TsvReport final : public SalesReport {
 protected:
  std::string header(const std::string& region) const override { return "#" + (region.empty() ? std::string("*") : region) + "\n"; }
  std::string row(const Sale& s) const override { return s.product + "\t" + std::to_string(s.units) + "\t" + std::to_string(s.cents) + "\n"; }
  std::string footer(int units, long long cents) const override { return "=\t" + std::to_string(units) + "\t" + std::to_string(cents) + "\n"; }
};

std::vector<Sale> sales() {
  return {{"EU", "Mug", 3, 3600}, {"US", "Tee", 2, 4000}, {"EU", "Cap", 1, 1205}, {"EU", "Bag", 1, 1205}, {"EU", "Void", 0, 9999}};
}
}  // namespace

TEST(Goal, SalesReportIsAnAbstractBase) {
  static_assert(std::is_abstract<SalesReport>::value, "SalesReport must be abstract");
  static_assert(std::has_virtual_destructor<SalesReport>::value, "SalesReport needs a virtual destructor");
  EXPECT_TRUE(true);
}

TEST(Goal, NewFormatGetsFilteringAndSortingFree) {
  const TsvReport tsv;
  EXPECT_EQ(tsv.render(sales(), "EU"), std::string("#EU\nMug\t3\t3600\nBag\t1\t1205\nCap\t1\t1205\n=\t5\t6010\n"));
}

TEST(Goal, NewFormatGetsTotalsFree) {
  const TsvReport tsv;
  EXPECT_EQ(tsv.render(sales(), ""), std::string("#*\nTee\t2\t4000\nMug\t3\t3600\nBag\t1\t1205\nCap\t1\t1205\n=\t7\t10010\n"));
  EXPECT_EQ(tsv.render({}, "US"), std::string("#US\n=\t0\t0\n"));
}

TEST(Goal, ConcreteReportsMatchTheOldEntryPoints) {
  const SalesReports facade(sales());
  EXPECT_EQ(CsvReport().render(sales(), "EU"), facade.csv("EU"));
  EXPECT_EQ(MarkdownReport().render(sales(), ""), facade.markdown(""));
}

TEST(Goal, ReportsWorkThroughTheBase) {
  const CsvReport csv;
  const SalesReport& base = csv;
  EXPECT_EQ(base.render({{"US", "Pen", 1, 150}}, ""), std::string("region,product,units,cents\nUS,Pen,1,150\ntotal,,1,150\n"));
}
