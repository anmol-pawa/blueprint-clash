// A consumer group on a partitioned log (CURRICULUM H8), as a fluid model in closed form.
//
// The model: events are spread evenly over the partitions, except for one hot key whose events all go to one of them.
// A partition is read by exactly one consumer of the group. Partitions are dealt out as evenly as their number allows,
// so with more consumers than partitions the rest stand by. A consumer that gets less than it can process keeps up; one that
// gets more works at its limit, and its partitions fall further behind for as long as this lasts.

export interface GroupSpec {
  partitions: number;
  consumers: number;
  /** Events per second over the whole topic. */
  rate: number;
  /** Events per second one consumer can process. */
  perConsumer: number;
  /** Share of all events that belong to the hottest key (0 = none stands out). */
  hottest?: number;
}

export interface GroupLoad {
  /** Consumers without any partition. */
  idle: number;
  /** Events per second that the busiest consumer is sent. */
  busiest: number;
  /** Events per second that the group processes. */
  processed: number;
  /** Events per second by which the group falls behind (0 = it keeps up). */
  lagGrowth: number;
}

const positiveInt = (name: string, v: number) => {
  if (!Number.isInteger(v) || v < 1) throw new RangeError(`${name} must be a positive integer`);
};

export function groupLoad({ partitions, consumers, rate, perConsumer, hottest = 0 }: GroupSpec): GroupLoad {
  positiveInt("partitions", partitions);
  positiveInt("consumers", consumers);
  if (!(rate >= 0) || !(perConsumer > 0)) throw new RangeError("need rate >= 0 and perConsumer > 0");
  if (!(hottest >= 0 && hottest <= 1)) throw new RangeError("hottest must be a share");
  const active = Math.min(partitions, consumers);
  const base = (rate * (1 - hottest)) / partitions, hot = rate * hottest;
  const few = Math.floor(partitions / active), extra = partitions % active;
  // The hot partition belongs to a consumer with the fewest partitions: the best case.
  const sent = Array.from({ length: active }, (_, i) => base * (i < extra ? few + 1 : few) + (i === active - 1 ? hot : 0));
  const processed = sent.reduce((sum, v) => sum + Math.min(v, perConsumer), 0);
  return { idle: consumers - active, busiest: Math.max(...sent), processed, lagGrowth: Math.max(0, rate - processed) };
}

/** Fewest consumers that keep up, or Infinity when no number of them does with this many partitions. */
export function consumersToKeepUp(spec: Omit<GroupSpec, "consumers">): number {
  for (let c = 1; c <= spec.partitions; c++) if (groupLoad({ ...spec, consumers: c }).lagGrowth <= spec.rate * 1e-12) return c;
  return Infinity;
}
