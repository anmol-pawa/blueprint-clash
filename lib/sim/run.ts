// Runs a scenario through the fluid tick model and flattens the result into chart series plus a
// summary. Pure: the playground calls it inside a Web Worker, tests call it directly.
import type { Scenario } from "./presets";
import { Simulation, edgeKey } from "./tick";
import { piecewiseRate } from "./topology";

/** Errors below this share of the offered load in a tick count as "healthy" for the summary. */
export const HEALTHY_ERROR_SHARE = 0.01;

export interface ScenarioSeries {
  t: number[];
  offered: number[];
  goodput: number[];
  errors: number[];
  /** Sum of every component's backlog at the end of the tick. */
  backlog: number[];
  /** Mean end-to-end latency, milliseconds. */
  latencyMs: number[];
  /** Per component: utilisation ρ (offered / capacity) and backlog. */
  nodes: Record<string, { rho: number[]; backlog: number[] }>;
  /** Per cached edge ("from->to"): hit ratio per tick. */
  cacheHit: Record<string, number[]>;
  /** Per load-balanced component: each instance's utilisation per tick (instanceRho[id][i][t]). */
  instanceRho: Record<string, number[][]>;
  /**
   * Per autoscaled component: instances paid for (booting included), capacity in warm-instance
   * units, and the instances the offered load needs at the target utilisation (arrivals / (one
   * instance's capacity x target)), which shows the scaler's lag.
   */
  scaling: Record<string, { instances: number[]; effective: number[]; needed: number[] }>;
}

export interface ScenarioSummary {
  offered: number;
  goodput: number;
  /** goodput / offered over the whole run (1 when nothing was offered). */
  successRatio: number;
  peakBacklog: number;
  peakLatencyMs: number;
  /** Component with the highest peak utilisation (pool ρ behind a balancer), and that peak. */
  hottest: { id: string; rho: number };
  /** Instance with the highest peak utilisation across every balancer, or null without one. */
  hottestInstance: { id: string; index: number; rho: number } | null;
  /** Instance-seconds paid for across every autoscaled component (the cost side), or null without one. */
  instanceSeconds: number | null;
  /** Ticks in which more than HEALTHY_ERROR_SHARE of the offered load failed. */
  unhealthyTicks: number;
  /** Last unhealthy tick, or null when every tick was healthy. */
  lastUnhealthy: number | null;
}

export interface ScenarioRun {
  series: ScenarioSeries;
  summary: ScenarioSummary;
}

export function runScenario(scenario: Scenario): ScenarioRun {
  const sim = new Simulation(scenario.topology, piecewiseRate(scenario.traffic));
  const ids = scenario.topology.components.map((c) => c.id);
  const series: ScenarioSeries = {
    t: [],
    offered: [],
    goodput: [],
    errors: [],
    backlog: [],
    latencyMs: [],
    nodes: Object.fromEntries(ids.map((id) => [id, { rho: [], backlog: [] }])),
    cacheHit: Object.fromEntries(scenario.topology.edges.filter((e) => e.cache).map((e) => [edgeKey(e), []])),
    instanceRho: Object.fromEntries(
      scenario.topology.components.filter((c) => c.balancer).map((c) => [c.id, (c.balancer?.instances ?? []).map(() => [] as number[])]),
    ),
    scaling: Object.fromEntries(
      scenario.topology.components.filter((c) => c.autoscale).map((c) => [c.id, { instances: [], effective: [], needed: [] }]),
    ),
  };
  const scaled = scenario.topology.components.filter((c) => c.autoscale);
  let instanceSeconds: number | null = scaled.length > 0 ? 0 : null;
  let hottestInstance: ScenarioSummary["hottestInstance"] = null;
  let offered = 0;
  let goodput = 0;
  let peakBacklog = 0;
  let peakLatencyMs = 0;
  let unhealthyTicks = 0;
  let lastUnhealthy: number | null = null;
  const hottest = { id: ids[0] ?? "", rho: 0 };

  for (const tick of sim.run(scenario.seconds)) {
    let backlog = 0;
    for (const id of ids) {
      const n = tick.nodes[id];
      backlog += n.backlog;
      series.nodes[id].rho.push(n.rho);
      series.nodes[id].backlog.push(n.backlog);
      if (n.rho > hottest.rho) Object.assign(hottest, { id, rho: n.rho });
    }
    for (const [key, hits] of Object.entries(series.cacheHit)) hits.push(tick.cacheHit[key] ?? 0);
    for (const [id, perInstance] of Object.entries(series.instanceRho)) {
      (tick.nodes[id].instances ?? []).forEach((inst, index) => {
        perInstance[index].push(inst.rho);
        if (!hottestInstance || inst.rho > hottestInstance.rho) hottestInstance = { id, index, rho: inst.rho };
      });
    }
    for (const c of scaled) {
      const node = tick.nodes[c.id];
      const fleet = node.scaling;
      const out = series.scaling[c.id];
      out.instances.push(fleet?.instances ?? 0);
      out.effective.push(fleet?.effective ?? 0);
      out.needed.push(node.arrivals / (c.servers * c.serviceRate * (c.autoscale?.target ?? 1)));
      instanceSeconds = (instanceSeconds ?? 0) + (fleet?.instances ?? 0);
    }
    const latencyMs = tick.meanLatency * 1000;
    series.t.push(tick.t);
    series.offered.push(tick.offered);
    series.goodput.push(tick.goodput);
    series.errors.push(tick.errors);
    series.backlog.push(backlog);
    series.latencyMs.push(latencyMs);
    offered += tick.offered;
    goodput += tick.goodput;
    peakBacklog = Math.max(peakBacklog, backlog);
    peakLatencyMs = Math.max(peakLatencyMs, latencyMs);
    if (tick.errors > HEALTHY_ERROR_SHARE * tick.offered) {
      unhealthyTicks += 1;
      lastUnhealthy = tick.t;
    }
  }
  return {
    series,
    summary: {
      offered,
      goodput,
      successRatio: offered > 0 ? goodput / offered : 1,
      peakBacklog,
      peakLatencyMs,
      hottest,
      hottestInstance,
      instanceSeconds,
      unhealthyTicks,
      lastUnhealthy,
    },
  };
}
