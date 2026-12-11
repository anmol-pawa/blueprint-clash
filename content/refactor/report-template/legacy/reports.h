#pragma once
#include <algorithm>
#include <string>
#include <vector>

struct Sale {
  std::string region;
  std::string product;
  int units;  // 0 or less: a voided line, never reported
  long long cents;
};

// Finance asked for CSV; then the wiki wanted Markdown, so csv() was copied and edited. A third format
// (TSV for the warehouse) is next, and every fix to the filtering or sorting has to be made twice already.
class SalesReports {
 public:
  explicit SalesReports(std::vector<Sale> sales) : sales_(std::move(sales)) {}

  // region "" means every region.
  std::string csv(const std::string& region) const {
    std::vector<Sale> rows;
    for (const auto& s : sales_) {
      if (s.units <= 0) continue;
      if (!region.empty() && s.region != region) continue;
      rows.push_back(s);
    }
    std::sort(rows.begin(), rows.end(), [](const Sale& a, const Sale& b) {
      if (a.cents != b.cents) return a.cents > b.cents;
      if (a.product != b.product) return a.product < b.product;
      return a.region < b.region;
    });
    int units = 0;
    long long cents = 0;
    for (const auto& s : rows) {
      units += s.units;
      cents += s.cents;
    }
    std::string out = "region,product,units,cents\n";
    for (const auto& s : rows) {
      std::string product = s.product;
      bool quote = false;
      for (const char c : product)
        if (c == ',' || c == '"') quote = true;
      if (quote) {
        std::string escaped = "\"";
        for (const char c : product) {
          if (c == '"') escaped += '"';
          escaped += c;
        }
        product = escaped + "\"";
      }
      out += s.region + "," + product + ",";
      out += std::to_string(s.units) + ",";
      out += std::to_string(s.cents) + "\n";
    }
    out += "total,,";
    out += std::to_string(units) + ",";
    out += std::to_string(cents) + "\n";
    return out;
  }

  std::string markdown(const std::string& region) const {
    std::vector<Sale> rows;
    for (const auto& s : sales_) {
      if (s.units <= 0) continue;
      if (!region.empty() && s.region != region) continue;
      rows.push_back(s);
    }
    std::sort(rows.begin(), rows.end(), [](const Sale& a, const Sale& b) {
      if (a.cents != b.cents) return a.cents > b.cents;
      if (a.product != b.product) return a.product < b.product;
      return a.region < b.region;
    });
    int units = 0;
    long long cents = 0;
    for (const auto& s : rows) {
      units += s.units;
      cents += s.cents;
    }
    std::string out = "## Sales: ";
    out += region.empty() ? "all regions" : region;
    out += "\n\n";
    out += "| Region | Product | Units | Amount |\n";
    out += "|---|---|---:|---:|\n";
    for (const auto& s : rows) {
      std::string product;
      for (const char c : s.product) {
        if (c == '|') product += '\\';
        product += c;
      }
      const long long frac = s.cents % 100;
      out += "| " + s.region + " | ";
      out += product + " | ";
      out += std::to_string(s.units) + " | $";
      out += std::to_string(s.cents / 100) + "." + (frac < 10 ? "0" : "") + std::to_string(frac);
      out += " |\n";
    }
    const long long frac = cents % 100;
    out += "| **Total** | | ";
    out += std::to_string(units) + " | $";
    out += std::to_string(cents / 100) + "." + (frac < 10 ? "0" : "") + std::to_string(frac);
    out += " |\n";
    return out;
  }

 private:
  std::vector<Sale> sales_;
};
