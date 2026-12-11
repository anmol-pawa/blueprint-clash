import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "report-template",
  title: "Copy-paste reports: one skeleton, many formats",
  goal: "Pull the shared steps of `csv()` and `markdown()` (filter, sort, total) into a `SalesReport` base whose non-virtual `render` calls three format hooks (Template Method). `CsvReport` and `MarkdownReport` supply only the hooks, so a new format is three small functions. Keep every existing test green.",
  concepts: ["Template Method", "non-virtual interface", "remove duplication", "intentional vs accidental differences", "refactoring under a green suite"],
  targets: ["long-function"],
  hints: [
    "Put `csv()` and `markdown()` side by side and mark every line that differs. The filter, the sort and the totals are identical; the header, each row and the footer differ. The identical part is the skeleton, the differing parts are the hooks.",
    "Declare `SalesReport` with a virtual destructor, a public non-virtual `render(sales, region)` and three protected pure virtual hooks: `header(region)`, `row(sale)`, `footer(units, cents)`. Move the filter and sort into a private helper of the base. Then write `CsvReport` and `MarkdownReport` as `final` classes with only the hooks.",
    "The escaping is not duplication: CSV quotes commas and doubles quotes, Markdown escapes pipes. Give each its own helper (`csvField`, `markdownCell`) called from that format's `row`. Finally `SalesReports::csv` becomes `return CsvReport().render(sales_, region);`.",
  ],
  wrong: [
    { dir: "kept_voids", fails: "behaviour", failingTests: ["Filter.VoidedLinesAreSkipped"], reason: "The merged filter keeps only the region test and drops `units <= 0`. Both copies had the check, three lines apart from the region test, and it was lost while combining them into one condition. Voided lines now show up and the totals go negative." },
    { dir: "shared_escape", fails: "behaviour", failingTests: ["Markdown.PipesAreEscapedCommasAreNot"], reason: "Sees two escaping loops, decides they are duplication, and uses the CSV one in both formats. They looked alike but encode different rules: Markdown now quotes `Cap, red` and leaves the pipe unescaped, which breaks the table. Only accidental differences should be merged; intentional ones become hooks." },
    { dir: "skeleton_left_behind", fails: "goal", failingTests: ["Goal.NewFormatGetsFilteringAndSortingFree"], reason: "Extracts the formats into classes but leaves the filter and sort in `SalesReports`, which hands each report pre-filtered rows. The old entry points still work, so every existing test passes, but a new format written against `SalesReport` gets voided lines, other regions and no ordering: the skeleton is not in the template." },
  ],
};
