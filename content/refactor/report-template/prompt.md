# Copy-paste reports

Finance asked for a CSV sales report. Then the wiki wanted Markdown, so someone copied `csv()`, renamed it `markdown()` and changed the formatting. Both work and the suite proves it. The warehouse now wants TSV, and every fix to the filtering or the sort order already has to be made in two places. Senior Review flags both functions as too long.

**Your goal:** one skeleton, many formats (Template Method). The hidden goal tests write a new format using only the three hooks:

```cpp
class SalesReport {
 public:
  virtual ~SalesReport() = default;
  // The fixed steps: skip voided lines, keep the region ("" = all), sort, total, emit. Not virtual.
  std::string render(const std::vector<Sale>& sales, const std::string& region) const;

 protected:
  virtual std::string header(const std::string& region) const = 0;
  virtual std::string row(const Sale& s) const = 0;
  virtual std::string footer(int units, long long cents) const = 0;
};

class CsvReport final : public SalesReport { /* hooks only */ };
class MarkdownReport final : public SalesReport { /* hooks only */ };
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green, byte for byte: the sort order, the skipped voided lines, CSV quoting and Markdown pipe escaping.
- Keep the file name `reports.h` and the existing `SalesReports` class with `csv(region)` and `markdown(region)`.
- Hidden goal tests define a TSV report with only `header`, `row` and `footer`, and check that it gets the filtering, sorting and totals for free, and that `CsvReport` and `MarkdownReport` match the old entry points.
- You are scored on the suite staying green, the goal tests, the `long-function` findings removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
