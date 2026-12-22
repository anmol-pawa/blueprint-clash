import { qpsFromUsers, serversNeeded, storageBytes } from "@/lib/estimation";
import type { Scenario } from "@/lib/forge/types";
import { num, pct, rate, size, spoken, times } from "./shared";

export const chat: Scenario = {
  id: "chat",
  title: "Chat service",
  blurb: "Message rate, history, open connections and the gateway fleet.",
  brief: "A messaging app keeps one open connection per online user and stores every message. Two different things need sizing: messages and connections.",
  givens: [
    { key: "dau", label: "Daily active users", options: [50e6, 100e6, 500e6], show: num },
    { key: "messages", label: "Messages sent per user per day", options: [20, 40], show: num },
    { key: "bytes", label: "Stored per message", options: [200], show: size },
    { key: "copies", label: "Copies of the data", options: [3], show: times },
    { key: "online", label: "Online at the busiest moment", options: [0.1, 0.2], show: pct },
    { key: "perServer", label: "Connections one gateway can hold", options: [50e3, 100e3], show: num },
    { key: "fill", label: "Fill each gateway to", options: [0.7], show: pct },
  ],
  steps: [
    {
      key: "sendQps",
      title: "Average message rate",
      prompt: "How many messages are sent per second, on average?",
      quantity: "perSecond",
      precision: "magnitude",
      solve: (v) => qpsFromUsers(v.dau, v.messages),
      hint: "Users times messages each, divided by the seconds in a day.",
      working: (v) => `${num(v.dau)} x ${v.messages} / 86,400 s = ${rate(v.sendQps)}`,
      soWhat: () => "A steady stream of small appends. That favours a store that writes sequentially, such as an LSM-tree design, partitioned by conversation so one chat's history sits together in order.",
      traps: [
        { solve: (v) => (v.dau * v.messages) / 3600, diagnosis: "You divided by the seconds in an hour. A day has 86,400." },
        { solve: (v) => v.dau / 86_400, diagnosis: "That is one message per user per day." },
      ],
    },
    {
      key: "yearly",
      title: "A year of history",
      prompt: "How much storage does one year of messages take, copies included?",
      quantity: "bytes",
      precision: "computed",
      solve: (v) => storageBytes(v.dau * v.messages, v.bytes, 1, v.copies),
      hint: "Messages per day, times bytes per message, times 365, times copies.",
      working: (v) => `${num(v.dau * v.messages)} x ${size(v.bytes)} x 365 x ${v.copies} = ${size(v.yearly)}`,
      soWhat: () => "People mostly read recent messages, so old partitions can move to cheaper disks. Ask whether history must be kept for ever: retention is a product and legal decision, and it changes this number more than any schema does.",
      traps: [
        { solve: (v) => storageBytes(v.dau * v.messages, v.bytes, 1, 1), diagnosis: "That is a single copy. Multiply by the number of replicas." },
        { solve: (v) => v.dau * v.messages * v.bytes * v.copies, diagnosis: "That is one day of messages, not a year." },
      ],
    },
    {
      key: "connections",
      title: "Open connections",
      prompt: "How many connections are open at the busiest moment?",
      quantity: "count",
      precision: "magnitude",
      solve: (v) => v.dau * v.online,
      hint: "Each online user holds one connection, whether they type or not. Message rate does not matter.",
      working: (v) => `${num(v.dau)} x ${pct(v.online)} = ${num(v.connections)}`,
      soWhat: () => "Connections cost memory, not CPU, so the gateway tier scales on a different number than the message store. Keep the gateways separate, and record in a shared place which gateway holds which user.",
      traps: [
        { solve: (v) => v.dau, diagnosis: "That is everyone who opens the app at some point in the day. They are not all online at once." },
        { solve: (v) => v.sendQps, diagnosis: "That is messages per second. A silent user still holds a connection." },
      ],
    },
    {
      key: "gateways",
      title: "Gateway fleet",
      prompt: "How many gateway servers do you run, leaving the stated headroom?",
      quantity: "count",
      precision: "computed",
      solve: (v) => serversNeeded(v.connections, v.perServer, v.fill),
      hint: "Divide the connections by what one gateway may hold after headroom: capacity times the fill limit. Round up.",
      working: (v) => `${num(v.connections)} / (${num(v.perServer)} x ${v.fill}) = ${num(v.gateways)} gateways`,
      soWhat: () => "Headroom is for failures: when a gateway dies, its users all reconnect to the others at once. Bigger gateways mean fewer machines but a larger reconnect storm, so clients should reconnect after a random delay.",
      traps: [
        { solve: (v) => v.connections / v.perServer, diagnosis: "That fills every gateway to the brim. Lose one and its users have nowhere to go." },
      ],
    },
  ],
  say: (v) => `Roughly ${spoken(v.sendQps, "messages")} on average and ${size(v.yearly)} a year. Separately, ${num(v.connections)} open connections need about ${num(v.gateways)} gateways with headroom, so I would scale gateways and storage independently.`,
  atTenX: "Finding the recipient becomes the hard part. Every message needs to know which gateway holds each receiver, and that lookup, plus presence updates that fan out to every contact, grows faster than the messages themselves. Presence is the first thing to make approximate.",
};
