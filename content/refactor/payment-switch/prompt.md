# The payment switch

`PaymentProcessor` has charged cards, wallets, bank transfers and vouchers correctly for years. Its fee, route and refund rules live in two `switch` statements over `MethodType`, so each new payment method has meant editing both, and a partner now wants to plug in their own voucher rules without a release of this file.

**Your goal:** introduce this interface and route both `process` and `refundable` through it.

```cpp
class PaymentMethod {
 public:
  virtual ~PaymentMethod() = default;
  virtual long long fee(const Payment& p) const = 0;
  virtual std::string route(const Payment& p) const = 0;
  virtual long long refundable(const Payment& p, long long requested) const = 0;
};

// on PaymentProcessor: replaces the behaviour for one type; the processor owns the method
void use(MethodType type, std::unique_ptr<PaymentMethod> method);
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp` in the editor, read-only) must stay green. A refactor changes structure, never output: not even one cent of rounding.
- Hidden goal tests plug in a method the processor has never seen and check that it decides fees, routes and refunds, and that the processor owns it.
- Keep the file name `payments.h` and the existing public API (`Payment`, `Receipt`, `MethodType`, `process`, `refundable`).
- You are scored on the suite staying green, the goal tests, the `type-tag-switch` findings removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
