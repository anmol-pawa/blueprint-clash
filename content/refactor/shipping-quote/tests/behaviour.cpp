#include <string>
#include <vector>
#include "bp_test.h"
#include "shipping.h"

namespace {
Quote quoteFor(const Shipment& s) {
  const ShippingCalculator calc;
  return calc.quote(s);
}
}  // namespace

TEST(Validation, ServiceAndEmptyShipmentsAreRefused) {
  EXPECT_EQ(quoteFor(Shipment{{{20, 20, 20, 1000}}, "GB", "GB", "", "overnight"}).error, std::string("unknown service"));
  EXPECT_EQ(quoteFor(Shipment{{}, "GB", "GB", "", "standard"}).error, std::string("no parcels"));
  EXPECT_EQ(quoteFor(Shipment{{}, "GB", "GB", "", "standard"}).cents, 0LL);
}

TEST(Validation, FirstBadParcelWins) {
  // Parcel 1 is too heavy and parcel 2 has no size: the report names the first parcel that fails any check.
  const Quote q = quoteFor(Shipment{{{20, 20, 20, 31000}, {0, 10, 10, 100}}, "GB", "GB", "", "standard"});
  EXPECT_EQ(q.error, std::string("parcel 1: over 30 kg"));
  EXPECT_EQ(quoteFor(Shipment{{{20, 20, 20, 1000}, {0, 10, 10, 100}}, "GB", "GB", "", "standard"}).error,
            std::string("parcel 2: bad size"));
  EXPECT_TRUE(q.lines.empty());
}

TEST(Domestic, StandardQuoteReadsAsAReceipt) {
  const Quote q = quoteFor(Shipment{{{30, 20, 10, 1200}}, "GB", "GB", "LS1 4AP", "standard"});
  EXPECT_EQ(q.error, std::string(""));
  EXPECT_EQ(q.zone, std::string("domestic"));
  EXPECT_EQ(q.billableGrams, 1500);
  EXPECT_EQ(q.cents, 583LL);
  const std::vector<std::string> lines = {"domestic 2 kg: 540", "fuel 8%: 43", "total: 583"};
  EXPECT_EQ(q.lines, lines);
}

TEST(Weight, BulkyBoxesPayForTheirVolume) {
  // 60 x 40 x 40 cm weighs 3 kg but bills as 19.5 kg.
  const Quote q = quoteFor(Shipment{{{60, 40, 40, 3000}}, "GB", "GB", "M1 1AA", "standard"});
  EXPECT_EQ(q.billableGrams, 19500);
  EXPECT_EQ(q.cents, 2332LL);
}

TEST(Eu, EachParcelIsRoundedBeforeSumming) {
  const Quote q = quoteFor(Shipment{{{20, 20, 20, 800}, {30, 30, 20, 2600}}, "FR", "DE", "10115", "standard"});
  EXPECT_EQ(q.zone, std::string("eu"));
  EXPECT_EQ(q.billableGrams, 6000);
  EXPECT_EQ(q.cents, 1944LL);
}

TEST(Express, FuelIsChargedOnTheExpressPrice) {
  const Quote q = quoteFor(Shipment{{{40, 30, 20, 4200}}, "DE", "DE", "80331", "express"});
  const std::vector<std::string> lines = {"domestic 5 kg: 810", "express: 1215", "fuel 8%: 97", "total: 1312"};
  EXPECT_EQ(q.lines, lines);
  EXPECT_EQ(q.cents, 1312LL);
}

TEST(Remote, SurchargeIsPerParcelAndAfterExpress) {
  const Quote two = quoteFor(Shipment{{{10, 10, 10, 400}, {20, 10, 10, 900}}, "GB", "GB", "HS2 9AA", "standard"});
  EXPECT_EQ(two.cents, 1339LL);
  const Quote fast = quoteFor(Shipment{{{10, 10, 10, 400}}, "GB", "GB", "ZE1 0AA", "express"});
  const std::vector<std::string> lines = {"domestic 1 kg: 450", "express: 675", "remote area: 350", "fuel 8%: 82", "total: 1107"};
  EXPECT_EQ(fast.lines, lines);
}

TEST(World, OutsideTheEuAndNoRemoteSurcharge) {
  const Quote q = quoteFor(Shipment{{{25, 25, 25, 5100}}, "FR", "US", "10001", "standard"});
  EXPECT_EQ(q.zone, std::string("world"));
  EXPECT_EQ(q.billableGrams, 5500);
  EXPECT_EQ(q.cents, 3780LL);
  // A remote postcode abroad is the partner carrier's problem: no surcharge line.
  EXPECT_EQ(quoteFor(Shipment{{{10, 10, 10, 400}}, "US", "GB", "HS2 9AA", "standard"}).cents, 1620LL);
}
