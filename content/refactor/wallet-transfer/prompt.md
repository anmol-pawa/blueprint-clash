# Strings all the way down

`Wallet` holds multi-currency accounts and moves money between them for a fee. It works, and its tests are green. But every method takes ids, currency codes and amounts as `std::string` and `long long`, so each one checks the same formats again, and `transfer(from, to, currency, cents)` has three strings in a row that the compiler will happily accept in any order. Finance now wants per-currency fees and the mobile team wants to call the wallet directly instead of through the console. Before anyone adds a fourth string parameter, the values need types.

**Your goal:** introduce these value types and make `Wallet` speak them.

```cpp
class AccountId {  // "AC-" then 4 digits
 public:
  static std::optional<AccountId> parse(std::string_view text);  // the only way to make one
  const std::string& str() const;
};                 // plus == and <
class Currency {   // 3 upper-case letters
 public:
  static std::optional<Currency> parse(std::string_view code);
  const std::string& code() const;
};                 // plus == and <
class Money {      // minor units (1250 is 12.50) that know their currency
 public:
  Money(long long cents, Currency currency);
  static Money zero(Currency currency);
  static std::optional<Money> parse(std::string_view amount, const Currency& currency);  // "12.5", "7", "0.05"
  long long cents() const;
  const Currency& currency() const;
  std::string str() const;  // "12.50 EUR"
};                 // plus +, -, < and == (same currency only)
Money transferFee(const Money& amount);  // 0.5%, rounded up to the cent, at least 0.10

// Wallet: open(const AccountId&, const std::string& owner, const Currency&), deposit(const AccountId&, const Money&),
//         transfer(const AccountId& from, const AccountId& to, const Money&) all still return "ok" or "error: ...";
//         std::optional<Money> balance(const AccountId&) const; Money feesCollected(const Currency&) const.
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) drives everything through `applyLine` and must stay green: every answer and every error message, in the same order of checks.
- Hidden goal tests check that the raw-value signatures are gone, that no raw string or number converts silently into a value type, and that the parsers, `Money` arithmetic, the fee and the new `Wallet` signatures behave.
- Keep the file name `wallet.h`, the class name `Wallet` and the free function `applyLine`.
- You are scored on the suite staying green, the goal tests, the `swappable-params` finding removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
