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

// Template Method: `render` is the fixed skeleton (filter, sort, total, then emit), the hooks are the format.
// `render` is deliberately not virtual, so no format can skip the filtering or reorder the steps.
class SalesReport {
 public:
  virtual ~SalesReport() = default;

  // region "" means every region.
  std::string render(const std::vector<Sale>& sales, const std::string& region) const {
    const std::vector<Sale> rows = selectAndSort(sales, region);
    int units = 0;
    long long cents = 0;
    std::string out = header(region);
    for (const auto& s : rows) {
      units += s.units;
      cents += s.cents;
      out += row(s);
    }
    return out + footer(units, cents);
  }

 protected:
  virtual std::string header(const std::string& region) const = 0;
  virtual std::string row(const Sale& s) const = 0;
  virtual std::string footer(int units, long long cents) const = 0;

 private:
  static std::vector<Sale> selectAndSort(const std::vector<Sale>& sales, const std::string& region) {
    std::vector<Sale> rows;
    for (const auto& s : sales)
      if (s.units > 0 && (region.empty() || s.region == region)) rows.push_back(s);
    std::sort(rows.begin(), rows.end(), [](const Sale& a, const Sale& b) {
      if (a.cents != b.cents) return a.cents > b.cents;
      if (a.product != b.product) return a.product < b.product;
      return a.region < b.region;
    });
    return rows;
  }
};

// RFC 4180 style: a field with a comma or a quote is quoted, and quotes inside it are doubled.
inline std::string csvField(const std::string& text) {
  if (text.find_first_of(",\"") == std::string::npos) return text;
  std::string out = "\"";
  for (const char c : text) {
    if (c == '"') out += '"';
    out += c;
  }
  return out + "\"";
}

// A pipe would end a Markdown table cell, so it is escaped; commas are fine.
inline std::string markdownCell(const std::string& text) {
  std::string out;
  for (const char c : text) {
    if (c == '|') out += '\\';
    out += c;
  }
  return out;
}

inline std::string dollars(long long cents) {
  const long long frac = cents % 100;
  return "$" + std::to_string(cents / 100) + "." + (frac < 10 ? "0" : "") + std::to_string(frac);
}

class CsvReport final : public SalesReport {
 protected:
  std::string header(const std::string&) const override { return "region,product,units,cents\n"; }
  std::string row(const Sale& s) const override {
    return s.region + "," + csvField(s.product) + "," + std::to_string(s.units) + "," + std::to_string(s.cents) + "\n";
  }
  std::string footer(int units, long long cents) const override {
    return "total,," + std::to_string(units) + "," + std::to_string(cents) + "\n";
  }
};

class MarkdownReport final : public SalesReport {
 protected:
  std::string header(const std::string& region) const override {
    return "## Sales: " + (region.empty() ? std::string("all regions") : region) +
           "\n\n| Region | Product | Units | Amount |\n|---|---|---:|---:|\n";
  }
  std::string row(const Sale& s) const override {
    return "| " + s.region + " | " + markdownCell(s.product) + " | " + std::to_string(s.units) + " | " + dollars(s.cents) + " |\n";
  }
  std::string footer(int units, long long cents) const override {
    return "| **Total** | | " + std::to_string(units) + " | " + dollars(cents) + " |\n";
  }
};

// The old entry points, kept for existing callers; each is now one line.
class SalesReports {
 public:
  explicit SalesReports(std::vector<Sale> sales) : sales_(std::move(sales)) {}

  std::string csv(const std::string& region) const { return CsvReport().render(sales_, region); }
  std::string markdown(const std::string& region) const { return MarkdownReport().render(sales_, region); }

 private:
  std::vector<Sale> sales_;
};
