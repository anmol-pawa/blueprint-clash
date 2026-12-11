# The order god class

`OrderProcessor` started as "place an order". Over the years it learned stock levels, prices, coupons, regional tax, customer messages and the revenue figure. It works, and the suite proves it, but a tax change, a new coupon, a warehouse service and an SMS gateway are all waiting on this one class, and Senior Review flags it as a god class (18 methods).

**Your goal:** extract collaborators so each has one reason to change, and let callers give the processor their own notifier. The hidden goal tests use these three:

```cpp
class Notifier {
 public:
  virtual ~Notifier() = default;
  virtual void send(const std::string& customer, const std::string& text) = 0;
};

class Inventory {      // stock only
 public:
  void add(const std::string& sku, int qty);
  int available(const std::string& sku) const;
  bool reserve(const std::vector<LineItem>& items);   // all or nothing
  void release(const std::vector<LineItem>& items);
};

class Pricing {        // coupons and tax, no state
 public:
  bool knowsCoupon(const std::string& coupon) const;  // "" counts as known
  long long total(long long subtotal, const std::string& coupon, const std::string& region) const;
};

// on OrderProcessor: takes ownership; messages go to this notifier instead of the outbox
explicit OrderProcessor(std::unique_ptr<Notifier> notifier);
```

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green: same totals to the cent, same messages word for word, same stock after a rejection.
- Keep the file name `orders.h` and the existing public API (`addProduct`, `restock`, `stockOf`, `place`, `cancel`, `revenue`, `openOrders`, `outbox`). A default-constructed processor still collects messages in `outbox()`.
- Hidden goal tests inject a notifier the processor has never seen, check it receives every confirmation, rejection and cancellation, that the processor owns it, and use `Inventory` and `Pricing` on their own.
- You are scored on the suite staying green, the goal tests, the `god-class` finding removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
