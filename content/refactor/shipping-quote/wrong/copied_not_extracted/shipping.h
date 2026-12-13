#pragma once
#include <algorithm>
#include <array>
#include <cstddef>
#include <string>
#include <vector>

struct Parcel {
  int lengthCm = 0;
  int widthCm = 0;
  int heightCm = 0;
  int weightGrams = 0;
};

struct Shipment {
  std::vector<Parcel> parcels;
  std::string fromCountry;
  std::string toCountry;
  std::string toPostcode;
  std::string service;  // "standard" or "express"
};

struct Quote {
  std::string error;  // empty when the shipment can ship
  std::string zone;
  int billableGrams = 0;
  long long cents = 0;
  std::vector<std::string> lines;  // the receipt, in order
};

// The steps, written out again so they can be tested. quote() below is unchanged: one step at a time.
namespace shipping {

constexpr int kMaxParcelGrams = 30000;
constexpr long long kCubicCmPerGram = 5;  // a volumetric divisor of 5000 cm3 per kg
constexpr int kWeightStepGrams = 500;
constexpr int kGramsPerKilo = 1000;
constexpr long long kRemoteCentsPerParcel = 350;
constexpr long long kFuelPercent = 8;
constexpr long long kPercent = 100;
constexpr long long kExpressNumerator = 3;  // express costs 3/2 of the base price, rounded down
constexpr long long kExpressDenominator = 2;

struct Tariff {
  long long firstKiloCents;
  long long extraKiloCents;
};

constexpr Tariff kDomesticTariff{450, 90};
constexpr Tariff kEuTariff{900, 180};
constexpr Tariff kWorldTariff{1500, 400};

inline bool isService(const std::string& service) { return service == "standard" || service == "express"; }

// "" when the parcel can ship. Size is checked before weight, as the counter staff do.
inline std::string parcelProblem(const Parcel& p) {
  if (p.lengthCm <= 0 || p.widthCm <= 0 || p.heightCm <= 0 || p.weightGrams <= 0) return "bad size";
  if (p.weightGrams > kMaxParcelGrams) return "over 30 kg";
  return "";
}

// "" when the shipment can ship; otherwise the first problem, parcels in order.
inline std::string problemWith(const Shipment& s) {
  if (!isService(s.service)) return "unknown service";
  if (s.parcels.empty()) return "no parcels";
  for (std::size_t i = 0; i < s.parcels.size(); ++i) {
    const std::string problem = parcelProblem(s.parcels[i]);
    if (!problem.empty()) return "parcel " + std::to_string(i + 1) + ": " + problem;
  }
  return "";
}

// The larger of actual and volumetric weight, rounded up to the next 500 g.
inline int billableGrams(const Parcel& p) {
  const long long volume = 1LL * p.lengthCm * p.widthCm * p.heightCm;
  const int volumetric = static_cast<int>((volume + kCubicCmPerGram - 1) / kCubicCmPerGram);
  const int heavier = std::max(p.weightGrams, volumetric);
  return (heavier + kWeightStepGrams / 2) / kWeightStepGrams * kWeightStepGrams;
}

// Each parcel is rounded on its own, then summed.
inline int totalBillableGrams(const Shipment& s) {
  int total = 0;
  for (const Parcel& p : s.parcels) total += billableGrams(p);
  return total;
}

inline bool inEu(const std::string& country) {
  static const std::array<const char*, 10> members = {"AT", "BE", "DE", "ES", "FR", "IE", "IT", "NL", "PL", "PT"};
  return std::find(members.begin(), members.end(), country) != members.end();
}

inline std::string zoneFor(const std::string& from, const std::string& to) {
  if (from == to) return "domestic";
  if (inEu(from) && inEu(to)) return "eu";
  return "world";
}

inline Tariff tariffFor(const std::string& zone) {
  if (zone == "domestic") return kDomesticTariff;
  if (zone == "eu") return kEuTariff;
  return kWorldTariff;
}

inline int startedKilos(int grams) { return (grams + kGramsPerKilo - 1) / kGramsPerKilo; }

// A first kilo, then each started kilo.
inline long long baseCents(const std::string& zone, int grams) {
  const Tariff t = tariffFor(zone);
  return t.firstKiloCents + t.extraKiloCents * (startedKilos(grams) - 1);
}

inline long long expressCents(long long cents) { return cents * kExpressNumerator / kExpressDenominator; }

// Remote areas are a domestic surcharge, per parcel; abroad the partner carrier prices them.
inline long long remoteCents(const Shipment& s, const std::string& zone) {
  const std::string area = s.toPostcode.substr(0, 2);
  const bool remote = area == "HS" || area == "ZE" || area == "KW";
  if (zone != "domestic" || !remote) return 0;
  return kRemoteCentsPerParcel * static_cast<long long>(s.parcels.size());
}

// Fuel is charged on everything before it, rounded down.
inline long long fuelCents(long long subtotal) { return subtotal * kFuelPercent / kPercent; }

inline std::string line(const std::string& label, long long cents) { return label + ": " + std::to_string(cents); }

}  // namespace shipping

class ShippingCalculator {
 public:
  Quote quote(const Shipment& s) const {
    Quote q;
    // check the shipment
    if (s.service != "standard" && s.service != "express") {
      q.error = "unknown service";
      return q;
    }
    if (s.parcels.empty()) {
      q.error = "no parcels";
      return q;
    }
    for (std::size_t i = 0; i < s.parcels.size(); ++i) {
      const Parcel& p = s.parcels[i];
      if (p.lengthCm <= 0 || p.widthCm <= 0 || p.heightCm <= 0 || p.weightGrams <= 0) {
        q.error = "parcel " + std::to_string(i + 1) + ": bad size";
        return q;
      }
      if (p.weightGrams > 30000) {
        q.error = "parcel " + std::to_string(i + 1) + ": over 30 kg";
        return q;
      }
    }
    // weigh: the larger of actual and volumetric weight, up to the next 500 g
    int billable = 0;
    for (const Parcel& p : s.parcels) {
      const long long volume = 1LL * p.lengthCm * p.widthCm * p.heightCm;
      const int volumetric = static_cast<int>((volume + 4) / 5);  // 5000 cm3 per kg
      const int heavier = std::max(p.weightGrams, volumetric);
      billable += (heavier + 499) / 500 * 500;
    }
    q.billableGrams = billable;
    // zone
    static const std::vector<std::string> eu = {"AT", "BE", "DE", "ES", "FR", "IE", "IT", "NL", "PL", "PT"};
    const bool fromEu = std::find(eu.begin(), eu.end(), s.fromCountry) != eu.end();
    const bool toEu = std::find(eu.begin(), eu.end(), s.toCountry) != eu.end();
    if (s.fromCountry == s.toCountry) {
      q.zone = "domestic";
    } else if (fromEu && toEu) {
      q.zone = "eu";
    } else {
      q.zone = "world";
    }
    // price: a first kilo, then each started kilo
    const int kg = (billable + 999) / 1000;
    long long price = 0;
    if (q.zone == "domestic") {
      price = 450 + 90LL * (kg - 1);
    } else if (q.zone == "eu") {
      price = 900 + 180LL * (kg - 1);
    } else {
      price = 1500 + 400LL * (kg - 1);
    }
    q.lines.push_back(q.zone + " " + std::to_string(kg) + " kg: " + std::to_string(price));
    if (s.service == "express") {
      price = price * 3 / 2;
      q.lines.push_back("express: " + std::to_string(price));
    }
    // remote areas (domestic only), per parcel
    const std::string area = s.toPostcode.substr(0, 2);
    if (q.zone == "domestic" && (area == "HS" || area == "ZE" || area == "KW")) {
      const long long remote = 350LL * static_cast<long long>(s.parcels.size());
      q.lines.push_back("remote area: " + std::to_string(remote));
      price += remote;
    }
    // fuel on everything so far, rounded down
    const long long fuel = price * 8 / 100;
    q.lines.push_back("fuel 8%: " + std::to_string(fuel));
    q.cents = price + fuel;
    q.lines.push_back("total: " + std::to_string(q.cents));
    return q;
  }
};
