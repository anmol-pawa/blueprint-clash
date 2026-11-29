// Load balancer model (ARCH §4, D2b). Given a pool of instances behind a balancer, estimate each
// instance's share of traffic, its utilisation and the mean response time, per algorithm.
// Every estimate names its method, because only some are exact:
//   random                 exact (Poisson splitting: each instance is M/M/k)
//   round-robin, k = 1     exact (each instance sees Erlang-N gaps: E_N/M/1 by the GI/M/1 root)
//   round-robin, k > 1     upper bound (M/M/k; regular arrivals only wait less)
//   weighted round-robin   approximation (M/M/k at the weighted share)
//   power-of-two, same     mean-field limit (N -> infinity), validated against simulation at N = 100
//   least-connections, same lower bound (one pooled M/M/(N·k) queue: no dispatcher beats a shared queue)
//   least-connections, mixed approximation (pooled queue with the same workers and capacity)
//   power-of-two, mixed    approximation (capacity-proportional shares, M/M/k each; conservative)
// lib/sim/balancerSim.ts holds the exact event simulator the tests compare against.
import { mmc } from "./queueing";

export type BalancerAlgorithm = "round-robin" | "weighted-round-robin" | "random" | "least-connections" | "power-of-two";

export const BALANCER_ALGORITHMS: readonly BalancerAlgorithm[] = [
  "round-robin",
  "weighted-round-robin",
  "random",
  "least-connections",
  "power-of-two",
];

export interface InstanceSpec {
  /** k: concurrent workers on this instance. */
  servers: number;
  /** μ: requests per second one worker completes. */
  serviceRate: number;
  /** Configured weight (weighted round robin, and the connection normaliser for dynamic picks). Default 1. */
  weight?: number;
}

export type EstimateMethod = "exact" | "upper-bound" | "lower-bound" | "mean-field" | "approximation";

export interface InstanceLoad {
  /** Fraction of requests sent to this instance. */
  share: number;
  arrivalRate: number;
  /** Utilisation ρ = λ_i / (k_i μ_i). */
  rho: number;
  /** Mean time in this instance (queue plus service), seconds. Infinity when ρ >= 1. */
  meanResponse: number;
}

export interface BalancerEstimate {
  algorithm: BalancerAlgorithm;
  instances: InstanceLoad[];
  /** Request-weighted mean response time. Infinity if any instance is overloaded. */
  meanResponse: number;
  /** Utilisation of the whole pool: λ / Σ k_i μ_i. */
  poolRho: number;
  maxRho: number;
  /** maxRho / poolRho: 1 means perfectly balanced work. */
  imbalance: number;
  method: EstimateMethod;
}

const weightOf = (i: InstanceSpec): number => i.weight ?? 1;
const capacityOf = (i: InstanceSpec): number => i.servers * i.serviceRate;

export function validatePool(instances: readonly InstanceSpec[]): void {
  if (instances.length < 1) throw new RangeError("a balancer needs at least one instance");
  for (const i of instances) {
    if (!Number.isInteger(i.servers) || i.servers < 1) throw new RangeError("instance servers must be a positive integer");
    if (!(i.serviceRate > 0)) throw new RangeError("instance serviceRate must be positive");
    if (!(weightOf(i) > 0)) throw new RangeError("instance weight must be positive");
  }
}

export function isHomogeneous(instances: readonly InstanceSpec[]): boolean {
  const a = instances[0];
  return instances.every((i) => i.servers === a.servers && i.serviceRate === a.serviceRate);
}

/** Traffic shares the model assumes for each algorithm. */
export function balancerShares(algorithm: BalancerAlgorithm, instances: readonly InstanceSpec[]): number[] {
  validatePool(instances);
  const n = instances.length;
  switch (algorithm) {
    case "random":
    case "round-robin":
      return instances.map(() => 1 / n);
    case "weighted-round-robin": {
      const total = instances.reduce((s, i) => s + weightOf(i), 0);
      return instances.map((i) => weightOf(i) / total);
    }
    case "least-connections":
    case "power-of-two": {
      // Dynamic pickers steer work toward whoever drains fastest; model that as equal utilisation.
      const total = instances.reduce((s, i) => s + capacityOf(i), 0);
      return instances.map((i) => capacityOf(i) / total);
    }
  }
}

/**
 * Mean response of E_n/M/1: arrivals every n-th event of a Poisson stream (what round robin over
 * n instances delivers to each one). GI/M/1: σ = A*(μ(1-σ)) with A*(s) = (nλ/(nλ+s))^n, W = 1/(μ(1-σ)).
 */
export function erlangArrivalsResponse(n: number, lambda: number, mu: number): number {
  if (lambda >= mu) return Infinity;
  if (lambda <= 0) return 1 / mu;
  const stage = n * lambda;
  let sigma = 0;
  for (let it = 0; it < 100_000; it++) {
    const next = Math.pow(stage / (stage + mu * (1 - sigma)), n);
    if (Math.abs(next - sigma) < 1e-14) {
      sigma = next;
      break;
    }
    sigma = next;
  }
  return 1 / (mu * (1 - sigma));
}

/**
 * Mean-field limit of "join the shortest of d sampled queues" (d = 1 is random, d = 2 power of two)
 * for many identical instances with k workers each. s_i = fraction of instances holding at least i
 * requests. Balancing flow across each level gives λ s_{i-1}^d = μ Σ_{j>=i} min(j,k)(s_j - s_{j+1}), i.e.
 *   i >= k:  s_i = (λ / kμ) s_{i-1}^d
 *   i <  k:  λ s_{i-1}^d = μ (i s_i + s_{i+1} + ... + s_k)
 * Given s_k the lower levels follow downward, so s_k is found by bisection on s_0 = 1.
 * Returns the mean response L / λ in seconds, with λ the per-instance arrival rate.
 */
export function meanFieldResponse(d: number, k: number, lambda: number, mu: number): number {
  if (!Number.isInteger(d) || d < 1 || !Number.isInteger(k) || k < 1) throw new RangeError("d and k must be positive integers");
  if (lambda >= k * mu) return Infinity;
  if (lambda <= 0) return 1 / mu;
  const a = lambda / mu;
  // Levels 1..k from s_k = x; returns them (index 0 holds the implied s_0).
  const below = (x: number): number[] => {
    const s = new Array<number>(k + 1).fill(0);
    s[k] = x;
    let upper = 0; // s_{i+1} + ... + s_k
    for (let i = k; i >= 1; i--) {
      s[i - 1] = Math.pow((i * s[i] + upper) / a, 1 / d);
      upper += s[i];
    }
    return s;
  };
  let lo = 0;
  let hi = 1;
  for (let it = 0; it < 200; it++) {
    const mid = (lo + hi) / 2;
    if (below(mid)[0] > 1) hi = mid;
    else lo = mid;
  }
  const s = below((lo + hi) / 2);
  let inSystem = 0;
  for (let i = 1; i <= k; i++) inSystem += s[i];
  const ratio = lambda / (k * mu);
  let tail = s[k];
  if (d === 1) inSystem += (tail * ratio) / (1 - ratio); // geometric tail
  else {
    for (let i = 0; i < 10_000; i++) {
      tail = ratio * Math.pow(tail, d);
      inSystem += tail;
      if (tail < 1e-17) break;
    }
  }
  return inSystem / lambda;
}

/** Closed form of the d = 2, k = 1 mean-field fixed point: s_i = ρ^(2^i - 1), so W = (1/μ) Σ ρ^(2^i - 2). */
export function powerOfTwoClosedForm(lambda: number, mu: number): number {
  const rho = lambda / mu;
  if (rho >= 1) return Infinity;
  let sum = 0;
  for (let i = 1; i < 60; i++) {
    const term = Math.pow(rho, Math.pow(2, i) - 2);
    sum += term;
    if (term < 1e-16) break;
  }
  return sum / mu;
}

export function estimateBalancer(algorithm: BalancerAlgorithm, instances: readonly InstanceSpec[], lambda: number): BalancerEstimate {
  if (!(lambda >= 0)) throw new RangeError("lambda must be non-negative");
  const shares = balancerShares(algorithm, instances);
  const n = instances.length;
  const homogeneous = isHomogeneous(instances);
  const poolCapacity = instances.reduce((s, i) => s + capacityOf(i), 0);
  const loads: InstanceLoad[] = instances.map((inst, idx) => {
    const arrivalRate = lambda * shares[idx];
    return { share: shares[idx], arrivalRate, rho: arrivalRate / capacityOf(inst), meanResponse: 0 };
  });
  let method: EstimateMethod;
  const mmk = (idx: number): number => mmc(instances[idx].servers, loads[idx].arrivalRate, instances[idx].serviceRate).meanResponse;

  if (algorithm === "random") {
    method = "exact";
    loads.forEach((l, idx) => (l.meanResponse = mmk(idx)));
  } else if (algorithm === "round-robin") {
    const singleWorker = instances.every((i) => i.servers === 1);
    method = singleWorker ? "exact" : "upper-bound";
    loads.forEach((l, idx) => {
      l.meanResponse = singleWorker ? erlangArrivalsResponse(n, l.arrivalRate, instances[idx].serviceRate) : mmk(idx);
    });
  } else if (algorithm === "least-connections") {
    // One pooled queue with the same total workers and capacity: exact lower bound for identical
    // instances, an approximation for a mixed pool (the slow instance still holds some requests).
    method = n === 1 ? "exact" : homogeneous ? "lower-bound" : "approximation";
    const workers = instances.reduce((s, i) => s + i.servers, 0);
    const t = mmc(workers, lambda, poolCapacity / workers).meanResponse;
    loads.forEach((l) => (l.meanResponse = t));
  } else if (algorithm === "power-of-two" && homogeneous) {
    method = n >= 2 ? "mean-field" : "exact";
    const t = meanFieldResponse(n >= 2 ? 2 : 1, instances[0].servers, loads[0].arrivalRate, instances[0].serviceRate);
    loads.forEach((l) => (l.meanResponse = t));
  } else {
    // Weighted round robin, or power of two on a mixed pool: M/M/k at the modelled share.
    method = "approximation";
    loads.forEach((l, idx) => (l.meanResponse = mmk(idx)));
  }

  const maxRho = Math.max(...loads.map((l) => l.rho));
  const poolRho = lambda / poolCapacity;
  const overloaded = loads.some((l) => l.rho >= 1);
  const meanResponse = overloaded ? Infinity : loads.reduce((s, l) => s + l.share * l.meanResponse, 0);
  return {
    algorithm,
    instances: loads,
    meanResponse,
    poolRho,
    maxRho,
    imbalance: poolRho > 0 ? maxRho / poolRho : 1,
    method,
  };
}
