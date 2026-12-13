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

// Each step of a quote, pure and testable on its own. ShippingCalculator::quote reads as their outline.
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
  return (heavier + kWeightStepGrams - 1) / kWeightStepGrams * kWeightStepGrams;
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
    using namespace shipping;
    Quote q;
    q.error = problemWith(s);
    if (!q.error.empty()) return q;
    q.billableGrams = totalBillableGrams(s);
    q.zone = zoneFor(s.fromCountry, s.toCountry);

    const long long base = baseCents(q.zone, q.billableGrams);
    const long long remote = remoteCents(s, q.zone);
    const long long fuel = fuelCents(base + remote);  // computed once, up front
    long long price = base;
    q.lines.push_back(line(q.zone + " " + std::to_string(startedKilos(q.billableGrams)) + " kg", price));
    if (s.service == "express") {
      price = expressCents(price);
      q.lines.push_back(line("express", price));
    }
    if (remote > 0) {
      price += remote;
      q.lines.push_back(line("remote area", remote));
    }
    q.lines.push_back(line("fuel 8%", fuel));
    q.cents = price + fuel;
    q.lines.push_back(line("total", q.cents));
    return q;
  }
};
