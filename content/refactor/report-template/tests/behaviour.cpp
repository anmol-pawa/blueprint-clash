#include "bp_test.h"
#include "reports.h"

namespace {
SalesReports sample() {
  return SalesReports({
      {"EU", "Mug", 3, 3600},
      {"US", "Tee", 2, 4000},
      {"EU", "Cap", 1, 1205},
      {"US", "Mug", 1, 1205},
      {"EU", "Void", 0, 9999},
      {"EU", "Pen", -2, -400},
  });
}
}  // namespace

TEST(Csv, AllRegionsSortedByAmountThenProductThenRegion) {
  EXPECT_EQ(sample().csv(""), std::string("region,product,units,cents\n"
                                          "US,Tee,2,4000\n"
                                          "EU,Mug,3,3600\n"
                                          "EU,Cap,1,1205\n"
                                          "US,Mug,1,1205\n"
                                          "total,,7,10010\n"));
}

TEST(Csv, FiltersByRegion) {
  EXPECT_EQ(sample().csv("EU"), std::string("region,product,units,cents\n"
                                            "EU,Mug,3,3600\n"
                                            "EU,Cap,1,1205\n"
                                            "total,,4,4805\n"));
}

TEST(Csv, QuotesCommasAndDoublesQuotes) {
  const SalesReports r({{"EU", "Mug, large", 1, 900}, {"EU", "The \"Pro\" pen", 1, 500}});
  EXPECT_EQ(r.csv(""), std::string("region,product,units,cents\n"
                                   "EU,\"Mug, large\",1,900\n"
                                   "EU,\"The \"\"Pro\"\" pen\",1,500\n"
                                   "total,,2,1400\n"));
}

TEST(Markdown, AllRegionsWithMoney) {
  EXPECT_EQ(sample().markdown(""), std::string("## Sales: all regions\n\n"
                                               "| Region | Product | Units | Amount |\n"
                                               "|---|---|---:|---:|\n"
                                               "| US | Tee | 2 | $40.00 |\n"
                                               "| EU | Mug | 3 | $36.00 |\n"
                                               "| EU | Cap | 1 | $12.05 |\n"
                                               "| US | Mug | 1 | $12.05 |\n"
                                               "| **Total** | | 7 | $100.10 |\n"));
}

TEST(Markdown, PipesAreEscapedCommasAreNot) {
  const SalesReports r({{"US", "Mug | large", 1, 900}, {"US", "Cap, red", 1, 5}});
  EXPECT_EQ(r.markdown("US"), std::string("## Sales: US\n\n"
                                          "| Region | Product | Units | Amount |\n"
                                          "|---|---|---:|---:|\n"
                                          "| US | Mug \\| large | 1 | $9.00 |\n"
                                          "| US | Cap, red | 1 | $0.05 |\n"
                                          "| **Total** | | 2 | $9.05 |\n"));
}

TEST(Filter, VoidedLinesAreSkipped) {
  const SalesReports r({{"EU", "Void", 0, 9999}, {"EU", "Refund", -1, -500}});
  EXPECT_EQ(r.csv("EU"), std::string("region,product,units,cents\ntotal,,0,0\n"));
  EXPECT_EQ(r.markdown("EU"), std::string("## Sales: EU\n\n| Region | Product | Units | Amount |\n|---|---|---:|---:|\n"
                                          "| **Total** | | 0 | $0.00 |\n"));
}

TEST(Filter, UnknownRegionGivesAnEmptyReport) {
  EXPECT_EQ(sample().csv("APAC"), std::string("region,product,units,cents\ntotal,,0,0\n"));
}
