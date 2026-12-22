import { cacheBytes, peakQps, qpsFromDaily, storageBytes } from "@/lib/estimation";
import type { Scenario } from "@/lib/forge/types";
import { num, pct, rate, size, spoken, times, years } from "./shared";

const RAM_PER_NODE = 64e9;

export const urlShortener: Scenario = {
  id: "url-shortener",
  title: "URL shortener",
  blurb: "Writes, peak reads, five years of links and the hot set.",
  brief: "A service turns long links into short ones and redirects every click. Links are written once and read many times. Size it before you draw it.",
  givens: [
    { key: "links", label: "New links per day", options: [20e6, 50e6, 100e6], show: num },
    { key: "readRatio", label: "Clicks per new link", options: [50, 100], show: times },
    { key: "peak", label: "Peak over average", options: [3, 4], show: times },
    { key: "record", label: "Stored per link", options: [500], show: size },
    { key: "years", label: "Kept for", options: [5], show: years },
    { key: "copies", label: "Copies of the data", options: [3], show: times },
    { key: "hot", label: "Links that take most clicks", options: [0.01, 0.02], show: pct },
  ],
  steps: [
    {
      key: "writeQps",
      title: "Average write rate",
      prompt: "How many new links per second, on average?",
      quantity: "perSecond",
      precision: "magnitude",
      solve: (v) => qpsFromDaily(v.links),
      hint: "Divide the daily count by the seconds in a day: 86,400, or 100,000 in your head.",
      working: (v) => `${num(v.links)} / 86,400 s = ${rate(v.writeQps)}`,
      soWhat: () => "A rate one well-indexed primary can plausibly take. Writes are not what shapes this design, so do not shard for them yet.",
      traps: [
        { solve: (v) => v.links / 3600, diagnosis: "That is links per second if the whole day fitted into one hour. A day has 86,400 seconds; an hour has 3,600." },
        { solve: (v) => v.links / 1440, diagnosis: "You divided by the minutes in a day, so this is links per minute." },
      ],
    },
    {
      key: "readQps",
      title: "Peak read rate",
      prompt: "How many redirects per second at the daily peak?",
      quantity: "perSecond",
      precision: "computed",
      solve: (v) => peakQps(v.writeQps * v.readRatio, v.peak),
      hint: "Average writes, times clicks per link, times the peak factor.",
      working: (v) => `${rate(v.writeQps)} x ${v.readRatio} x ${v.peak} = ${rate(v.readQps)}`,
      soWhat: () => "Reads outnumber writes by far, and a redirect never changes. That is the argument for a cache in front of the store, and it is worth more than any choice of database.",
      traps: [
        { solve: (v) => v.writeQps * v.readRatio, diagnosis: "That is the average. Size the fleet for the peak, or it falls over every evening." },
        { solve: (v) => v.writeQps * v.peak, diagnosis: "That is the peak write rate. Every link is also clicked many times." },
      ],
    },
    {
      key: "storage",
      title: "Storage",
      prompt: "How much disk do all the links need over the full retention, copies included?",
      quantity: "bytes",
      precision: "computed",
      solve: (v) => storageBytes(v.links, v.record, v.years, v.copies),
      hint: "Links per day, times bytes per link, times 365, times years, times copies.",
      working: (v) => `${num(v.links)} x ${size(v.record)} x 365 x ${v.years} x ${v.copies} = ${size(v.storage)}`,
      soWhat: () => "Size, not write rate, is what eventually splits this table. The short code is a natural partition key: high cardinality, and every read already has it.",
      traps: [
        { solve: (v) => storageBytes(v.links, v.record, v.years, 1), diagnosis: "That is one copy. The disks you buy hold every replica." },
        { solve: (v) => storageBytes(v.links, v.record, 1, v.copies), diagnosis: "That is one year. The links are kept longer." },
      ],
    },
    {
      key: "cache",
      title: "Cache for the hot links",
      prompt: "How much memory holds the hot share of all stored links? Add 30 % for keys and pointers.",
      quantity: "bytes",
      precision: "magnitude",
      solve: (v) => cacheBytes(v.links * 365 * v.years, v.hot, v.record, 1.3),
      hint: "Count every link stored over the retention, take the hot share, multiply by bytes per link and by 1.3. Copies do not matter here.",
      working: (v) => `${num(v.links * 365 * v.years)} links x ${pct(v.hot)} x ${size(v.record)} x 1.3 = ${size(v.cache)}`,
      soWhat: (v) => `With ${size(RAM_PER_NODE)} of usable memory per node that is about ${Math.ceil(v.cache / RAM_PER_NODE)} cache nodes, so keys need consistent hashing. A fixed hot share is a rule of thumb: measure the real hit ratio before buying.`,
      traps: [
        { solve: (v) => v.links * v.hot * v.record * 1.3, diagnosis: "That is the hot share of one day's links. Old links are clicked too, so start from everything stored." },
        { solve: (v) => v.links * 365 * v.years * v.record * 1.3, diagnosis: "That caches every link. Only the hot share needs memory." },
      ],
    },
  ],
  say: (v) => `About ${spoken(v.writeQps, "writes")} on average and ${spoken(v.readQps, "reads")} at peak, so it is read-heavy. ${size(v.storage)} over ${v.years} years with ${v.copies} copies means I will partition by short code, and a ${size(v.cache)} cache should absorb most clicks.`,
  atTenX: "The cache tier goes first: ten times the hot set and, worse, single viral links that no amount of sharding spreads out. A small in-process cache on each app server handles those, at the price of redirects that stay stale for a few seconds after a link is disabled.",
};
