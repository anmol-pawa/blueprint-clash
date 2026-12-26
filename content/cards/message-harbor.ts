import type { McqCard } from "@/lib/battle/cards";
import { consumersToKeepUp, groupLoad } from "@/lib/sim/consumerGroup";
import { attemptOutcomes, backoffDelay, burstAbsorption } from "@/lib/sim/messageQueue";

/**
 * Message Harbor (CURRICULUM H8): queues and load, logs and partitions, delivery, retries, outbox and sagas, streams, maths.
 * Figures come from solvers under test; `tests/message-content.test.ts` pins the answers worked by hand.
 * The right options are listed first here and shuffled on screen.
 */
type Topic = "flow" | "log" | "delivery" | "retry" | "outbox" | "stream" | "maths";
const card = (topic: Topic, id: string, level: 1 | 2 | 3, prompt: string, right: string, wrong: [string, string, string], explain: string): McqCard => ({
  id: `mh-${topic}-${id}`,
  kind: "mcq",
  topic: `H8.${topic}`,
  level,
  prompt,
  options: [right, ...wrong],
  answer: [0],
  explain,
});
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const burst = burstAbsorption({ baseRate: 100, burstRate: 1_100, burstSeconds: 60, drainRate: 300 });
const backoff = { maxAttempts: 5, backoffBase: 1, backoffFactor: 2, backoffCap: 60 };
const waits = [1, 2, 3, 4].reduce((sum, i) => sum + backoffDelay(backoff, i), 0);
const flaky = attemptOutcomes({ poisonShare: 0, transientFailure: 0.1 }, { ...backoff, maxAttempts: 3 });
const group = groupLoad({ partitions: 12, consumers: 20, rate: 9_000, perConsumer: 1_000 });

export const MESSAGE_HARBOR_DECK: McqCard[] = [
  // ---- Queues and load -------------------------------------------------------
  card("flow", "why", 1, "After an order is saved, the service also has to send an email that takes 2 seconds. Why put a message in a queue instead of sending it right there?",
    "The customer does not have to wait for the email", ["The email reaches the customer sooner than before", "The email can then never be sent more than once", "The mail server needs less time for each email"],
    "The work is the same, but it moves out of the request. It also survives a mail server that is down for a while. The price is one more system to run, and an email that may come late or twice."),
  card("flow", "not-async", 2, "Which of these should stay a direct call rather than become a message?",
    "Checking the password when someone logs in", ["Making smaller versions of an uploaded photo", "Updating the search index after an edit", "Sending the invoice after a purchase"],
    "The user cannot go on without the answer. If the caller has to wait for the result anyway, a queue only adds delay and more ways to fail."),
  card("flow", "steady", 2, "A queue has grown every day for two weeks. What does a bigger queue give you?",
    "Only time: consumers do less than arrives", ["A cure: the messages have more room to spread", "More speed: consumers fetch larger batches", "Nothing: a queue that is full becomes faster"],
    "A queue absorbs a burst, not a permanent shortage. On average the consumers must do more than arrives. Add consumers, make each message cheaper, or send fewer."),
  card("flow", "backpressure", 2, "What is backpressure?",
    "A slow consumer makes the producer slow down", ["A producer sends faster to fill up the queue", "A broker gives old messages a higher priority", "A consumer hands its messages to a faster one"],
    "Work that cannot be done should not pile up out of sight. Block the producer, refuse with a clear error, or let consumers pull only what they can handle."),
  card("flow", "bounded", 2, "Messages are worthless after 5 minutes. After an outage the queue holds 3 hours of them. What should have been set up?",
    "An expiry time, so that old messages are dropped", ["A larger queue, so that all of the messages fit in", "More retries, so that no message is given up early", "A second queue that holds a copy of every message"],
    "Without a limit, consumers spend hours on work that helps nobody, while fresh messages wait behind it and expire too. Drop what is too old, and count how much you dropped."),
  card("flow", "alarm", 2, "Which number tells you best whether users feel a slow queue?",
    "The age of the oldest message still waiting", ["The number of messages that wait in the queue", "The number of consumers connected to the queue", "The size in bytes of an average queued message"],
    "10,000 messages may be one second of work or a whole day. The age is already in the unit that users feel, and you can compare it directly with your promise."),

  // ---- Logs and partitions ---------------------------------------------------
  card("log", "queue-or-log", 1, "What does a log (as in Kafka) do that a classic work queue does not?",
    "It keeps messages after they have been read", ["It deletes messages as soon as they are read", "It sends each message to a single service only", "It lets a consumer work without a position"],
    "Reading only moves the reader's position. So several services can read the same events, and one of them can go back and read them again. A work queue forgets a message once it is done."),
  card("log", "order", 1, "A topic has 12 partitions. Which order does the log promise?",
    "The order within each partition", ["The order over the whole topic", "The order within each consumer group", "No order at all, only that nothing is lost"],
    "Partitions are read independently, so nothing orders them against each other. Events that must stay in order need the same key, which puts them into the same partition."),
  card("log", "key", 2, "Events of an order are created, paid, shipped. Consumers must see them in that order. Which key do you choose?",
    "The order id", ["The event type", "The time of day", "A random number"],
    "All events of one order then share a partition, and different orders still spread out. With the event type as the key, created and shipped would be read by different consumers."),
  card("log", "too-many", 1, "A topic has 8 partitions and the consumer group has 10 members. What do the last two do?",
    "They stand by without work", ["They share the busiest partitions", "They read copies of all the messages", "They take over the oldest messages"],
    "A partition belongs to one member of a group at a time. The number of partitions is therefore the limit on how many can work side by side. The spare ones take over when another fails."),
  card("log", "groups", 2, "Billing and analytics both need every order event. How do they read the topic?",
    "Each with a consumer group of its own", ["Together in a single consumer group", "Billing reads first and forwards them", "Each from its own half of the partitions"],
    "Every group has its own position and gets all of the events. Inside one group the events are divided, so each service would miss about half."),
  card("log", "add-partitions", 3, "Events are keyed by user. You raise the partitions from 12 to 24. What can go wrong?",
    "New events of a user may be read before their older ones", ["Old events are deleted when their partition is split up", "Consumers have to read the entire topic from the start", "Two consumers of a group then share the same partition"],
    "The key now maps to another partition for many users, while their older events still wait in the first one. Start with enough partitions, or let consumers finish the old ones before you switch."),
  card("log", "compaction", 3, "A topic holds the latest address of each customer, keyed by customer. What does log compaction do to it?",
    "It keeps at least the last value of every key", ["It keeps all of the values from the last few days", "It merges the partitions that have become too small", "It drops the customers that nobody has looked up"],
    "Older values of a key may be removed, so the topic stays about as big as the data. A new service can read it from the start and knows the current state. A delete is written as an empty value."),

  // ---- Delivery --------------------------------------------------------------
  card("delivery", "at-least", 1, "A consumer does the work first and then marks the message as done. It crashes in between. What happens?",
    "The message comes again and the work is repeated", ["The message is lost and the work is never done", "The message is marked as done by the broker itself", "The message waits until this same consumer is back"],
    "This is at-least-once delivery. The broker cannot know that the work was done. So make the work safe to repeat."),
  card("delivery", "at-most", 1, "For which messages is it fine to mark them as done before the work?",
    "Temperature readings sent every second", ["Payments that customers have approved", "Orders that a warehouse has to pack", "Requests to delete a person's data"],
    "Marking first means at most once: a crash loses the message. The next reading replaces a lost one. A lost payment is not replaced by anything."),
  card("delivery", "exactly-once", 2, "A broker promises exactly-once processing. Your consumer calls a payment company over HTTP. Does the promise cover that call?",
    "No: it ends where the broker's own data ends", ["Yes: the broker takes back calls that were repeated", "Yes: each message is handed to the consumer only once", "No: the promise is only about the order of messages"],
    "Such a promise covers reading, state and writing inside the broker. The outside world cannot be rolled back. Send the payment company the same idempotency key on every attempt."),
  card("delivery", "idempotent", 2, "Which of these handlers can run twice for one message without harm?",
    "Set the order's status to paid", ["Add 10 to the customer's points", "Insert a row with a new random id", "Send the customer a text message"],
    "Setting a value twice gives the same result. The other three each leave a second effect. Remember the message id with them, and skip a message that you have seen."),
  card("delivery", "same-transaction", 3, "A consumer checks whether the message id is known, does the work, then stores the id. Why can the work still happen twice?",
    "It may crash after the work, before it stores the id", ["The id changes each time that the message is sent again", "The check is slower than the time to send a message", "The broker deletes the ids when a consumer restarts"],
    "Two consumers can also both check before either one stores. Do the work and store the id in one transaction, with a unique constraint on the id."),
  card("delivery", "visibility", 2, "A queue hands out a message again if it is not finished within 30 seconds. A job sometimes takes 45. What happens?",
    "A second consumer starts it while the first still works", ["The first consumer is stopped by the queue after 30 seconds", "The message is lost when the 30 seconds have passed", "The queue waits, as it can see that the job is running"],
    "The queue only sees silence. Set the time well above the longest job, or let the consumer ask for more time while it works. The job still has to be safe to repeat."),

  // ---- Retries ---------------------------------------------------------------
  card("retry", "poison", 1, "One malformed message makes its consumer fail every time, and it is retried for ever. What do you add?",
    "A limit on attempts, then a dead-letter queue", ["A longer timeout, then more memory", "More consumers, so that one of them succeeds", "A higher priority, so that it is done first"],
    "It is called a poison message, and no number of attempts helps. Put it aside with its error, raise an alarm, and let the others pass."),
  card("retry", "dlq-after", 2, "The dead-letter queue has 4,000 messages. The bug that caused them is fixed. What now?",
    "Send them through again, slowly", ["Delete them, since they have failed", "Leave them, as the queue is their archive", "Send them through again, all at once"],
    "A dead-letter queue is a waiting room, so somebody must look after it. Replay at a limited rate, since the messages come on top of today's load. Some may be out of date by now, so handlers should check."),
  card("retry", "jitter", 2, "A dependency fails for a moment, and 5,000 consumers all wait 1, 2, 4 seconds between their attempts. Why add randomness to the waits?",
    "Otherwise they all come back at the same instant", ["Otherwise the waits add up to more than an hour", "Otherwise the messages change their order", "Otherwise the first attempt cannot be counted"],
    "They failed together, so without jitter they also retry together, and each wave knocks the service over again. Random waits spread the same attempts out."),
  card("retry", "which", 2, "Which failure is worth another attempt?",
    "The database did not answer in time", ["The amount in the message is negative", "The customer number does not exist", "The message is not valid JSON"],
    "A timeout may be gone in a second. The others fail in the same way each time, so send them to the dead-letter queue at once. After a timeout the write may have gone through, so the retry must be safe to repeat."),
  card("retry", "order", 3, "A partition is read in order. One message fails and will be retried in a minute. What are you choosing between?",
    "Blocking the messages behind it, or giving up their order", ["Losing the message, or reading the whole partition again", "Adding a partition to the topic, or removing a consumer", "Marking it as done twice, or sending it to every group"],
    "Block if later events of the same key depend on it. If not, move it to a retry topic and go on. In between: hold back only the messages with the same key."),
  card("retry", "layers", 3, "Service A calls B, and B calls C. Each makes up to 3 attempts. C is down. How many calls does C get for one request?",
    `${3 * 3}`, ["3", "6", "27"],
    "A tries B three times, and each time B tries C three times. Every further layer multiplies again. Retry in one layer only, ideally the one that knows whether the result still matters."),

  // ---- Outbox and sagas ------------------------------------------------------
  card("outbox", "dual-write", 1, "A service saves an order and then publishes an event. It crashes in between. What is the result?",
    "An order that no other service hears of", ["An event about an order that does not exist", "Two events about the same order", "Neither an order nor an event"],
    "The database and the broker do not share a transaction, so either order of the two steps has a gap. Publishing first gives the opposite fault: an event about an order that was never saved."),
  card("outbox", "how", 2, "How does the outbox pattern close the gap between saving a row and publishing an event?",
    "It saves the event in the same database transaction", ["It publishes the event before the transaction begins", "It locks the row until all consumers have answered", "It asks the broker to roll back the event on failure"],
    "Either both rows are there or neither. A separate relay then reads the outbox table and publishes. It tries until it succeeds, so nothing is lost."),
  card("outbox", "duplicates", 2, "You use an outbox. What must the consumers still be ready for?",
    "The same event arriving twice", ["Events that are missing for good", "Events about orders that were never saved", "Events that contain only half of an order"],
    "The relay can crash after it has published and before it has marked the event as sent. Then it publishes again. Give each event an id that consumers can remember."),
  card("outbox", "cdc", 3, "Instead of polling the outbox table, you read the database's own log of changes. What is this called, and what does it save?",
    "Change data capture: no polling queries on the table", ["Event sourcing: no table with the current state at all", "Two-phase commit: no crash between the two systems", "Log compaction: no old versions of a row in storage"],
    "Every committed change is in that log, in commit order. If you publish the changes of ordinary tables like this, other teams come to depend on your columns. An outbox table keeps the event format your own."),
  card("outbox", "saga", 2, "A trip needs a flight, a hotel and a car from three services. The car fails. What does a saga do?",
    "It cancels the hotel and the flight with new steps", ["It rolls all three back in one shared transaction", "It keeps the other two locked until a car is found", "It lets each service find out by itself what to do"],
    "Each step commits on its own and has a counter-step. Others can see the bookings in between, and that is the main cost. Steps that cannot be undone, such as sending an email, belong at the end."),
  card("outbox", "orchestrate", 3, "A saga of seven steps runs by events only: each service listens and reacts. Nobody can say any more where an order is stuck. What helps?",
    "One orchestrator that calls the steps and stores the state", ["More events, so that every service hears about each step", "One shared database, in which all services lock the order", "A shorter timeout, so that all of the steps fail earlier"],
    "Reacting to events (choreography) is fine for two or three steps, and nobody is in charge. With more steps, the flow deserves a place of its own where you can read it, resume it and measure it."),
  card("outbox", "two-phase", 3, "Two-phase commit would make several databases commit together. What is its main weakness?",
    "If the coordinator dies, the others may hold their locks and wait", ["If one participant is slow, the others commit without telling it", "It can leave one database committed and another one rolled back", "It works only as long as all of the databases are on one machine"],
    "After saying yes, a participant may neither commit nor give up on its own. Its rows stay locked until the coordinator is back. Many brokers and web APIs cannot take part at all."),

  // ---- Streams, event sourcing, CQRS -----------------------------------------
  card("stream", "sourcing", 2, "What does event sourcing store as the source of truth?",
    "Every change, from which the state is computed", ["The current state, with a time of last change", "A snapshot of the whole state for each day", "The requests that the service has turned down"],
    "An account is the sum of its bookings. You get a full history and can build new views of it. The price: old event formats have to stay readable for ever, and snapshots are needed so that loading stays fast."),
  card("stream", "cqrs", 2, "With CQRS, writes go to one model and reads to another that is built from events. What do users notice?",
    "A list may not show their change right away", ["A write is refused while someone is reading", "A read can return half of a transaction", "A change can be made only once in a minute"],
    "The read model follows a moment later. In return it can have just the shape that a screen needs. Worth it when reads and writes really differ, and too much for a simple form."),
  card("stream", "event-time", 2, "A phone was offline for an hour and then sends its taps. You count taps per minute. Which time decides the minute?",
    "The time of the tap, recorded on the phone", ["The time when the server received the tap", "The time when the count was last written", "The time when the phone was online again"],
    "This is event time. With arrival time, an hour of taps would land in a single minute. Phone clocks can be wrong, so reject times that are impossible."),
  card("stream", "watermark", 3, "In stream processing, what does a watermark of 12:05 say?",
    "Events from before 12:05 are now assumed to be complete", ["Events from after 12:05 will be thrown away on arrival", "All of the consumers had read the log up to 12:05", "The results from before 12:05 have been backed up"],
    "Then the windows that end by 12:05 can be closed. It is a guess. A later watermark waits for stragglers and delays results. An earlier one is quick and misses some, so decide what happens to those that come late."),
  card("stream", "windows", 2, "You want the number of failed logins in the last 5 minutes, updated every minute. Which window is it?",
    "A sliding (hopping) window", ["A tumbling window of 5 minutes", "A session window with a 5-minute gap", "A single window over all of the time"],
    "The windows overlap: each event counts in five of them. Tumbling windows do not overlap, so an attack across a boundary would be split in two."),
  card("stream", "replay", 3, "You fix a bug in a consumer and replay last month's events. The consumer also sends emails. What do you do first?",
    "Turn off the emails for the replay", ["Delete the events that led to emails", "Raise the number of partitions", "Give the replay a higher priority"],
    "Rebuilding a table is harmless, and sending 30 days of emails again is not. Separate computing state from acting on the world, so that you can replay the first alone."),

  // ---- Maths -----------------------------------------------------------------
  card("maths", "backlog", 2, `Normally 100 messages per second arrive. For one minute it is ${count(1_100)}. The consumers do 300 per second. How many messages wait at the end of that minute?`,
    `About ${count(burst.peakBacklog)}`, [`About ${count(66_000)}`, `About ${count(18_000)}`, `About ${count(60_000)}`],
    "800 more arrive than are done, for 60 seconds. The consumers work during the burst too, so do not count all that arrives."),
  card("maths", "drain", 3, `After a burst, ${count(burst.peakBacklog)} messages wait. 100 per second still arrive, and the consumers do 300. How long until the queue is empty?`,
    `About ${burst.drainSeconds / 60} minutes`, ["About 2 min 40 s", "About 2 minutes", "About 8 minutes"],
    "Only 200 per second are left for the backlog, since the other 100 are needed for new messages. 48,000 / 200 = 240 seconds, four times as long as the burst."),
  card("maths", "partitions", 2, `A topic gets ${count(9_000)} events per second, and a consumer can process ${count(1_000)}. With 12 partitions and 20 consumers, how many consumers have no work?`,
    `${group.idle}`, ["11", "0", "12"],
    "Twelve partitions occupy twelve consumers. Each gets 750 per second and keeps up. The other eight only wait in reserve."),
  card("maths", "uneven", 3, `The same topic: ${count(9_000)} events per second, 12 partitions, ${count(1_000)} per consumer. What is the smallest group that keeps up?`,
    `${consumersToKeepUp({ partitions: 12, rate: 9_000, perConsumer: 1_000 })} consumers`, ["9 consumers", "10 consumers", "6 consumers"],
    `Nine could do it by the sum, but partitions cannot be cut. With nine to eleven consumers, somebody gets two partitions, ${count(1_500)} per second, and falls behind.`),
  card("maths", "backoff", 2, "A message is tried 5 times. The waits between attempts start at 1 second and double each time. How long are the waits together?",
    `${waits} seconds`, ["31 seconds", "10 seconds", "16 seconds"],
    "Five attempts have four gaps: 1 + 2 + 4 + 8. If the usual outage lasts five minutes, every message reaches the dead-letter queue long before it is over."),
  card("maths", "dead", 2, "Each attempt fails with a chance of 10 %, independently. After 3 failed attempts a message is dead-lettered. How many of a million messages end up there?",
    `About ${count(flaky.dlqTransient * 1e6)}`, [`About ${count(100_000)}`, `About ${count(300_000)}`, "About 100"],
    "0.1 x 0.1 x 0.1 = one in a thousand. Real failures come in groups: when the dependency is down, all attempts fail together and the number is far higher."),
];
