# The nosy front desk

The tool library's `RentalDesk` has worked for a year. It is also the only class that knows anything: it asks each `Rental` for its start, days, daily rate and return day to work out a charge, asks again to write a description, and asks each `Member` for its tier and late returns to decide whether they may borrow. `Rental` and `Member` are bags of getters. The library now wants weekly rentals and a student tier, and every one of those rules would be another `if` inside the desk.

**Your goal:** move each rule to the data it reads, and delete the desk's versions.

```cpp
class Member {
 public:
  int discountPercent() const;                   // 10 for plus, 0 for basic
  bool mayBorrow(int activeRentals) const;       // tier limit, and fewer than 3 late returns
  void recordLateReturn();
  int lateReturns() const;
  // ...
};

class Rental {
 public:
  int dueDay() const;                            // start + booked days
  bool isOut() const;
  bool overdueOn(int today) const;               // out and past the due day
  int lateDays() const;                          // days past due once returned, else 0
  void markReturned(int day);
  long long chargeCents(int discountPercent) const;  // 0 while out
  std::string describe() const;                  // "#1 drill, day 4-7, returned day 9 (2 late)"
  // ...
};
```

`RentalDesk` keeps `join`, `rent`, `giveBack`, `overdue` and `show`, and no longer has `charge`, `describe`, `isOverdue` or `canBorrow`.

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green: every console answer, every cent.
- Hidden goal tests build a `Rental` or a `Member` on its own and call the methods above with edge cases (same-day returns, the due day itself, any discount percent, the third late return), and check that the desk no longer has the old methods.
- Keep the file name `rental.h`, the existing constructors, and `applyLine`.
- You are scored on the suite staying green, the goal tests, the `feature-envy` finding removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
