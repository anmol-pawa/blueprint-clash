import type { RefactorMeta } from "@/lib/refactor/types";

export const meta: RefactorMeta = {
  id: "wallet-transfer",
  title: "Strings all the way down: give money and ids their own types",
  goal: "Replace the raw strings and cents in `Wallet` with value types: `AccountId` and `Currency` that can only be made by `parse`, and `Money` that carries its currency and refuses to mix two. Pull the fee rule out as `transferFee(Money)`. The console still takes text and answers exactly as before; parsing happens there, once.",
  concepts: ["primitive obsession", "value types", "parse, don't validate", "explicit constructors", "whole-value Money", "swappable parameters"],
  targets: ["swappable-params"],
  hints: [
    "Count how often `validId` and `validCurrency` run on the same text, and look at `transfer(from, to, currency, cents)`: three strings in a row, and nothing but their order says which is which. What would it take for a malformed id to be impossible past the console?",
    "Make `AccountId` and `Currency` classes whose constructor is private and whose only door is `static std::optional<T> parse(std::string_view)`. Then `Money(cents, Currency)` with `+`, `-`, `<` that assert the currencies match, `parse(text, currency)` and `str()`. The wallet's methods take these types and stop checking formats; the console parses each word and turns a failed parse into the old error message.",
    "Keep the console's order of checks: ids, then currency, then the amount's format; the wallet then checks positive, same account, existence, currency match, funds. Two traps: a convenient non-explicit constructor (`AccountId(std::string)`) lets raw strings back in through every signature, and re-reading the amount with `strtod` accepts `12.345` and `1e3` that the old parser refused. The fee is `ceil(cents × 50 / 10000)` with a 10-cent floor.",
  ],
  wrong: [
    { dir: "stod_amounts", fails: "behaviour", failingTests: ["Deposit.RejectsBadAmounts"], reason: "Rewrites `Money::parse` with `std::strtod` and `llround`, because a library parser looks more robust than a digit loop. It accepts what the old grammar refused: `12.345` becomes 12.35, `1e3` becomes 1000.00, `.5` and `5.` go through. A value type's factory *is* the validation rule; changing how it reads text changes which inputs exist, and binary floating point is the wrong tool for an exact decimal amount anyway." },
    { dir: "fee_rounds_down", fails: "behaviour", failingTests: ["Transfer.FeeRoundsUpWithAFloor"], reason: "Moves the fee into `transferFee` and simplifies `(cents * 50 + 9999) / 10000` to `cents * 50 / 10000`, reading the `+ 9999` as noise. That was the round-up: 20.01 now pays 0.10 instead of 0.11. When you move arithmetic into a new type, move it character for character first and tidy it under the tests later." },
    { dir: "implicit_conversions", fails: "goal", failingTests: ["Goal.NoImplicitConversionFromRawValues"], reason: "Gives `AccountId` and `Currency` public constructors from `std::string` and `const char*` \"for convenient call sites\". The suite stays green because the console still uses `parse`, but `wallet.deposit(\"AC-12\", ...)` and `wallet.balance(\"anything\")` compile again with no check at all, so the types promise nothing. Single-argument constructors of value types are `explicit` (or private, behind a parsing factory)." },
  ],
};
