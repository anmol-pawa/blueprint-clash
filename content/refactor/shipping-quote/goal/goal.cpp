#include <string>
#include "bp_test.h"
#include "shipping.h"

// The steps of a quote, called on their own: each edge case is one line here instead of a whole shipment.

TEST(Goal, BillableWeightRoundsUpToHalfKilos) {
  EXPECT_EQ(shipping::billableGrams(Parcel{10, 10, 10, 500}), 500);   // volumetric 200 g
  EXPECT_EQ(shipping::billableGrams(Parcel{10, 10, 10, 501}), 1000);  // one gram over is the next step
  EXPECT_EQ(shipping::billableGrams(Parcel{1, 1, 1, 1}), 500);
  EXPECT_EQ(shipping::billableGrams(Parcel{33, 33, 33, 1}), 7500);    // 35937 cm3 -> 7188 g volumetric
  EXPECT_EQ(shipping::billableGrams(Parcel{50, 40, 30, 2000}), 12000);
}

TEST(Goal, ZonesAreSymmetric) {
  EXPECT_EQ(shipping::zoneFor("JP", "JP"), std::string("domestic"));
  EXPECT_EQ(shipping::zoneFor("FR", "DE"), std::string("eu"));
  EXPECT_EQ(shipping::zoneFor("DE", "FR"), std::string("eu"));
  EXPECT_EQ(shipping::zoneFor("GB", "FR"), std::string("world"));
  EXPECT_EQ(shipping::zoneFor("FR", "US"), std::string("world"));
}

TEST(Goal, BaseChargesEachStartedKilo) {
  EXPECT_EQ(shipping::baseCents("domestic", 500), 450LL);
  EXPECT_EQ(shipping::baseCents("domestic", 1000), 450LL);
  EXPECT_EQ(shipping::baseCents("domestic", 1500), 540LL);
  EXPECT_EQ(shipping::baseCents("eu", 2000), 1080LL);
  EXPECT_EQ(shipping::baseCents("world", 3500), 2700LL);
}

TEST(Goal, ProblemsComeFirstParcelFirst) {
  EXPECT_EQ(shipping::problemWith(Shipment{{{10, 10, 10, 100}}, "GB", "GB", "", "standard"}), std::string(""));
  EXPECT_EQ(shipping::problemWith(Shipment{{{10, 10, 10, 30000}}, "GB", "GB", "", "express"}), std::string(""));
  EXPECT_EQ(shipping::problemWith(Shipment{{{10, 10, 10, 30001}, {10, 0, 10, 5}}, "GB", "GB", "", "standard"}),
            std::string("parcel 1: over 30 kg"));
  EXPECT_EQ(shipping::problemWith(Shipment{{}, "GB", "GB", "", "economy"}), std::string("unknown service"));
}

TEST(Goal, FuelIsEightPercentRoundedDown) {
  EXPECT_EQ(shipping::fuelCents(0), 0LL);
  EXPECT_EQ(shipping::fuelCents(1000), 80LL);
  EXPECT_EQ(shipping::fuelCents(1249), 99LL);
  EXPECT_EQ(shipping::fuelCents(1250), 100LL);
}

TEST(Goal, TheStepsAddUpToTheQuote) {
  const Shipment s{{{40, 30, 20, 4200}, {10, 10, 10, 300}}, "GB", "GB", "KW1 4AA", "express"};
  const long long price = shipping::expressCents(shipping::baseCents("domestic", 5500)) + shipping::remoteCents(s, "domestic");
  const ShippingCalculator calc;
  EXPECT_EQ(calc.quote(s).cents, price + shipping::fuelCents(price));
  EXPECT_EQ(shipping::remoteCents(s, "world"), 0LL);
}
