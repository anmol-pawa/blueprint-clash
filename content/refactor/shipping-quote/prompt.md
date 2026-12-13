# The 70-line quote

`ShippingCalculator::quote` has priced parcels correctly for years. It validates, weighs, picks a zone, prices, adds express, remote-area and fuel surcharges, and writes the receipt, all in one function. The pricing team now wants to change the volumetric divisor and add a peak-season surcharge, and nobody can test one rule without building a whole shipment and reading a whole receipt.

**Your goal:** extract the steps into these free functions, and make `quote` call them.

```cpp
namespace shipping {
std::string problemWith(const Shipment& s);               // "" when it can ship, else the first problem
int billableGrams(const Parcel& p);                       // max(actual, volumetric), up to the next 500 g
std::string zoneFor(const std::string& from, const std::string& to);  // "domestic", "eu" or "world"
long long baseCents(const std::string& zone, int grams);  // first kilo + each started kilo
long long expressCents(long long cents);                  // 3/2, rounded down
long long remoteCents(const Shipment& s, const std::string& zone);    // 0 unless domestic and remote
long long fuelCents(long long subtotal);                  // 8%, rounded down
}
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green: every receipt line, every cent, every error message.
- Hidden goal tests call each step directly with edge cases (one gram over a step, symmetric zones, the first bad parcel), and check that the steps add up to `quote`.
- Keep the file name `shipping.h` and the existing types (`Parcel`, `Shipment`, `Quote`, `ShippingCalculator`).
- You are scored on the suite staying green, the goal tests, the `long-function` finding removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
