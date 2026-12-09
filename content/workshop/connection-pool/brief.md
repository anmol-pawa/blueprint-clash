# Connection pool

Your service talks to a database that allows only a few hundred connections across every instance, and opening one costs a TCP handshake, TLS and authentication: tens of milliseconds. Opening a connection per request is too slow, and keeping one per thread forever runs the database out of connections and leaves dead ones behind after a failover. You are writing the small in-process pool that lends connections out and takes them back.

What you know so far:

- Callers borrow a connection, use it, and give it back. Forgetting to give it back must be hard.
- There is a limit on how many connections may be open at once.
- Connections go stale: the server drops idle ones, and the operations team wants old ones recycled.
- Time arrives through a `Clock` and connections through a `ConnectionFactory` the caller supplies.

Your task: design and implement it behind the `pool::Pool` interface in `api.h`. The hidden tests call only that interface. Ask the interviewer questions first: "which idle connection do I lend, and when do I close one instead?" is where first drafts go wrong.
