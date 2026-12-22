import { bandwidthBitsPerSecond, missTraffic, serversNeeded } from "@/lib/estimation";
import type { Scenario } from "@/lib/forge/types";
import { bits, num, pct, size, time } from "./shared";

export const liveStream: Scenario = {
  id: "live-stream",
  title: "Live final",
  blurb: "One match, millions of viewers: egress, edge servers and origin load.",
  brief: "A sports final is streamed live. Everybody watches the same few seconds of video at the same time, so almost nothing here is about requests per second.",
  givens: [
    { key: "viewers", label: "Viewers at the same time", options: [2e6, 5e6, 10e6], show: num },
    { key: "bitrate", label: "Average video bitrate", options: [3e6, 5e6], show: bits },
    { key: "server", label: "Network card of one edge server", options: [25e9, 40e9], show: bits },
    { key: "fill", label: "Fill each card to", options: [0.6], show: pct },
    { key: "length", label: "Length of the match", options: [7200, 10_800], show: time },
    { key: "hit", label: "Edge cache hit ratio (by bytes)", options: [0.98, 0.99], show: pct },
  ],
  steps: [
    {
      key: "egress",
      title: "Total egress",
      prompt: "How much bandwidth do all viewers need together?",
      quantity: "bitsPerSecond",
      precision: "magnitude",
      solve: (v) => bandwidthBitsPerSecond(v.viewers, v.bitrate / 8),
      hint: "Every viewer pulls the full bitrate all the time. Multiply viewers by bitrate; both are already in bits.",
      working: (v) => `${num(v.viewers)} x ${bits(v.bitrate)} = ${bits(v.egress)}`,
      soWhat: () => "Numbers this size are met by many edge locations, often from more than one CDN. Using several costs contracts and complexity, and buys capacity and a way out when one has a bad night.",
      traps: [
        { solve: (v) => v.viewers * v.bitrate * 8, diagnosis: "The bitrate is already in bits, so there is no factor of 8 to add." },
        { solve: (v) => (v.viewers * v.bitrate) / 8, diagnosis: "That is the total in bytes per second. The question asks for bits." },
      ],
    },
    {
      key: "edges",
      title: "Edge servers",
      prompt: "How many edge servers carry that, leaving the stated headroom?",
      quantity: "count",
      precision: "computed",
      solve: (v) => serversNeeded(v.egress, v.server, v.fill),
      hint: "Divide total egress by the part of the network card you allow yourself to use. Round up.",
      working: (v) => `${bits(v.egress)} / (${bits(v.server)} x ${v.fill}) = ${num(v.edges)} servers`,
      soWhat: () => "This assumes the network card is the limit. That holds for sending ready-made segments, not for transcoding, which runs once per quality level near the source and never per viewer.",
      traps: [
        { solve: (v) => v.egress / v.server, diagnosis: "That runs every card at 100 %. Leave the headroom, or the first failure drops viewers." },
        { solve: (v) => v.egress / (v.server * v.fill * 8), diagnosis: "There is an extra factor of 8 here. Both numbers are in bits already." },
      ],
    },
    {
      key: "delivered",
      title: "Data delivered",
      prompt: "How many bytes are delivered over the whole match, if the audience stays?",
      quantity: "bytes",
      precision: "computed",
      solve: (v) => (v.egress * v.length) / 8,
      hint: "Bits per second, times the match in seconds, divided by 8 to get bytes.",
      working: (v) => `${bits(v.egress)} x ${num(v.length)} s / 8 = ${size(v.delivered)}`,
      soWhat: () => "CDNs commonly bill by volume, so this is the line that finance will ask about. A slightly lower top bitrate saves more than any server tuning, and some viewers will notice.",
      traps: [
        { solve: (v) => v.egress * v.length, diagnosis: "That is bits. Stored and billed data is counted in bytes: divide by 8." },
        { solve: (v) => (v.egress * 3600) / 8, diagnosis: "That is one hour. The match is longer." },
      ],
    },
    {
      key: "origin",
      title: "Origin load",
      prompt: "How much bandwidth still reaches the origin?",
      quantity: "bitsPerSecond",
      precision: "computed",
      solve: (v) => missTraffic(v.egress, v.hit),
      hint: "Only edge misses go back: egress times one minus the hit ratio.",
      working: (v) => `${bits(v.egress)} x (1 - ${v.hit}) = ${bits(v.origin)}`,
      soWhat: () => "Even a tiny miss ratio of a huge number is large. Because everyone wants the same new segment at once, let each edge collapse identical misses into one request, and put a shield cache in front of the origin.",
      traps: [
        { solve: (v) => v.egress * v.hit, diagnosis: "That is what the edge serves. The origin sees only the misses." },
        { solve: (v) => v.egress, diagnosis: "That is the full egress, as if there were no edge cache at all." },
      ],
    },
  ],
  say: (v) => `${num(v.viewers)} viewers at ${bits(v.bitrate)} is about ${bits(v.egress)}, or around ${num(v.edges)} edge servers with headroom. The edge must absorb nearly all of it: at ${pct(v.hit)} the origin still sees ${bits(v.origin)}.`,
  atTenX: "Capacity in the last mile and at network exchange points, which you cannot buy at short notice. The product answer is to degrade on purpose: cap the top quality for everyone before the stream starts to stall for some.",
};
