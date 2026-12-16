# The callback tangle

The workshop's parts room has four callback slots: `onChange`, `onLow`, `onOut` and `onBack`. `Shop::wire` fills them with lambdas that call the reorder planner, the alert board and the audit log, and check a `muted_` flag. It works, but each slot holds exactly one function, so the next system that wants to hear about low stock (a dashboard, a supplier email) must be squeezed into an existing lambda: assigning `room_.onLow` again would silently replace the planner and the board.

**Your goal:** replace the slots with Observer, and delete them.

```cpp
struct LevelChange {                  // one change, as a fact
  const std::string sku;
  const int before;
  const int after;
  const int threshold;
  const bool wasStocked;              // false for a part's first delivery
  bool ranOut() const;                // had stock, now 0
  bool becameLow() const;             // crossed down to the threshold (and did not run out)
  bool cameBack() const;              // stocked before, crossed back above the threshold
};

class StockObserver {
 public:
  virtual ~StockObserver() = default;
  virtual void onLevelChanged(const LevelChange& change) = 0;
};

class StockRoom {
 public:
  void subscribe(StockObserver& observer);    // once: a second subscribe changes nothing
  void unsubscribe(StockObserver& observer);  // safe to call twice, and from inside a notification
  // setThreshold, level, receive, pick as before
};
```

`AuditLog`, `ReorderPlanner` and `AlertBoard` implement `StockObserver`. `Shop` subscribes them once; `mute` and `unmute` unsubscribe and resubscribe the board.

**Rules of the arena**

- The green suite (`tests_behaviour.cpp`, read-only) must stay green: every console answer, in order.
- Hidden goal tests check that the room has no callback slots, classify hand-built `LevelChange` values (the threshold itself, out versus low, a first delivery), subscribe listeners the room has never seen, subscribe twice, unsubscribe twice, and have a listener leave while it is being notified.
- Keep the file name `stock.h`, the class names and `applyLine`.
- You are scored on the suite staying green, the goal tests, the `callback-slots` finding removed with no new serious finding, and a diff a reviewer can read (par is 1.5 times the reference diff).
