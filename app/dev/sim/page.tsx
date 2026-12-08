"use client";
import { useEffect, useMemo, useState } from "react";
import { PixelChart, type ChartLine } from "@/components/sim/PixelChart";
import { isLatest, simulateInWorker } from "@/lib/sim/browser/client";
import { cloneScenario, PRESETS, type Scenario } from "@/lib/sim/presets";
import type { CacheSpec } from "@/lib/sim/cache";
import { BALANCER_ALGORITHMS, type BalancerAlgorithm } from "@/lib/sim/balancer";
import type { PoolSpec } from "@/lib/sim/topology";
import { SCALING_POLICIES, type AutoscaleSpec, type ScalingPolicy } from "@/lib/sim/autoscale";
import type { ScenarioRun } from "@/lib/sim/run";
import type { ReplicaSetSpec } from "@/lib/sim/replicaSet";
import { SHARD_STRATEGIES, type ShardingSpec } from "@/lib/sim/shardSet";
import type { QuorumStoreSpec } from "@/lib/sim/quorumStore";
import type { QueueSpec } from "@/lib/sim/queueBroker";
import { MAX_TICK_LIMIT, type RateLimitSpec, type TickLimiter } from "@/lib/sim/rateLimitGate";
import type { CdnSpec } from "@/lib/sim/cdnTier";

const NODE_COLORS = ["#7dd3fc", "#fbbf24", "#a3e635", "#f472b6", "#c4b5fd", "#fb923c"];

interface NumFieldProps {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
}

function NumField({ label, value, step = 1, min = 0, max, onChange }: NumFieldProps) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs">
      <span className="opacity-75">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        className="min-h-11 w-full min-w-0 rounded border-2 border-[#060d20] bg-[#071027] px-2 font-mono text-sm text-sky-100"
        value={value}
        step={step}
        min={min}
        max={max}
        onChange={(e) => {
          const v = e.target.valueAsNumber;
          if (Number.isFinite(v)) onChange(v);
        }}
      />
    </label>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="panel px-3 py-2">
      <div className="text-xs opacity-70">{label}</div>
      <div className={`font-display text-lg ${warn ? "text-red-300" : "text-amber-200"}`}>{value}</div>
    </div>
  );
}

/** Cache-aside settings of a call: the call happens only on a miss (ARCH §4, Che approximation). */
function CacheFields({ cache, onEdit }: { cache: CacheSpec; onEdit: (f: (c: CacheSpec) => void) => void }) {
  const flush = cache.flushAt[0];
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="cache-fields">
      <p className="mb-2 text-xs opacity-75">
        Cache in front ({cache.policy.toUpperCase()}): this call is made only on a miss. Hit ratio from the {cache.policy === "lru" ? "Che approximation" : "TTL renewal formula"} over Zipf({cache.zipf}) keys.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumField label="keys" value={cache.keys} step={1000} min={1} max={1_000_000} onChange={(v) => onEdit((c) => (c.keys = Math.min(1_000_000, Math.max(1, Math.round(v)))))} />
        <NumField label="zipf s" value={cache.zipf} step={0.1} max={3} onChange={(v) => onEdit((c) => (c.zipf = Math.min(3, Math.max(0, v))))} />
        {cache.policy === "lru" ? (
          <NumField label="capacity (entries)" value={cache.capacity} step={500} onChange={(v) => onEdit((c) => (c.capacity = Math.max(0, Math.round(v))))} />
        ) : (
          <NumField label="ttl (s)" value={cache.ttl} step={1} onChange={(v) => onEdit((c) => (c.ttl = Math.max(0, v)))} />
        )}
        <NumField
          label="flush at s (-1 off)"
          value={flush ?? -1}
          min={-1}
          onChange={(v) => onEdit((c) => (c.flushAt = v < 0 ? [] : [Math.round(v)]))}
        />
      </div>
    </div>
  );
}

const ALGORITHM_NAMES: Record<BalancerAlgorithm, string> = {
  "round-robin": "Round robin",
  "weighted-round-robin": "Weighted round robin",
  random: "Random",
  "least-connections": "Least connections",
  "power-of-two": "Power of two choices",
};

/** A load-balanced pool: the algorithm and each instance's workers, speed and weight (ARCH §4, D2b). */
function PoolFields({ pool, onEdit }: { pool: PoolSpec; onEdit: (f: (p: PoolSpec) => void) => void }) {
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="pool-fields">
      <label className="flex min-w-0 flex-col gap-1 text-xs">
        <span className="opacity-75">balancer</span>
        <select
          className="min-h-11 w-full min-w-0 rounded border-2 border-[#060d20] bg-[#071027] px-2 font-mono text-sm text-sky-100"
          value={pool.algorithm}
          onChange={(e) => onEdit((p) => (p.algorithm = e.target.value as BalancerAlgorithm))}
        >
          {BALANCER_ALGORITHMS.map((a) => (
            <option key={a} value={a}>
              {ALGORITHM_NAMES[a]}
            </option>
          ))}
        </select>
      </label>
      <p className="my-2 text-xs opacity-75">Each instance has its own queue (the limit and timeout above apply per instance). Weights matter only to weighted round robin.</p>
      <div className="space-y-2">
        {pool.instances.map((inst, k) => (
          <div key={k} className="grid grid-cols-3 gap-2">
            <NumField label={`#${k + 1} workers`} value={inst.servers} min={1} max={500} onChange={(v) => onEdit((p) => (p.instances[k].servers = Math.max(1, Math.round(v))))} />
            <NumField label="μ (req/s)" value={inst.serviceRate} min={1} onChange={(v) => onEdit((p) => (p.instances[k].serviceRate = Math.max(1, v)))} />
            <NumField label="weight" value={inst.weight ?? 1} min={1} max={100} onChange={(v) => onEdit((p) => (p.instances[k].weight = Math.min(100, Math.max(1, Math.round(v)))))} />
          </div>
        ))}
      </div>
    </div>
  );
}

const POLICY_NAMES: Record<ScalingPolicy, string> = {
  tracking: "Target tracking",
  ratio: "Ratio (counts booting)",
};

/** Autoscaling settings of a component (ARCH §4, D2c). One instance = the servers x μ above. */
function AutoscaleFields({ spec, onEdit }: { spec: AutoscaleSpec; onEdit: (f: (a: AutoscaleSpec) => void) => void }) {
  const int = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="autoscale-fields">
      <label className="flex min-w-0 flex-col gap-1 text-xs">
        <span className="opacity-75">scaling policy</span>
        <select
          className="min-h-11 w-full min-w-0 rounded border-2 border-[#060d20] bg-[#071027] px-2 font-mono text-sm text-sky-100"
          value={spec.policy}
          onChange={(e) => onEdit((a) => (a.policy = e.target.value as ScalingPolicy))}
        >
          {SCALING_POLICIES.map((p) => (
            <option key={p} value={p}>
              {POLICY_NAMES[p]}
            </option>
          ))}
        </select>
      </label>
      <p className="my-2 text-xs opacity-75">Target tracking sizes the fleet from measured demand; ratio multiplies every instance, booting ones included, by the utilisation of those serving. Each instance is the servers × μ above. The queue limit and timeout apply to the whole fleet, balanced ideally.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumField
          label="min"
          value={spec.min}
          min={1}
          max={spec.max}
          onChange={(v) =>
            onEdit((a) => {
              a.min = int(v, 1, a.max);
              a.initial = Math.max(a.min, Math.min(a.max, a.initial ?? a.min));
            })
          }
        />
        <NumField
          label="max"
          value={spec.max}
          min={spec.min}
          max={1000}
          onChange={(v) =>
            onEdit((a) => {
              a.max = int(v, a.min, 1000);
              a.initial = Math.min(a.max, a.initial ?? a.min);
            })
          }
        />
        <NumField label="target ρ" value={spec.target} step={0.05} min={0.05} max={1} onChange={(v) => onEdit((a) => (a.target = Math.min(1, Math.max(0.05, v))))} />
        <NumField label="interval (s)" value={spec.interval} min={1} max={600} onChange={(v) => onEdit((a) => (a.interval = int(v, 1, 600)))} />
        <NumField label="metric window (s)" value={spec.window} min={1} max={900} onChange={(v) => onEdit((a) => (a.window = int(v, 1, 900)))} />
        <NumField label="boot delay (s)" value={spec.delay} max={900} onChange={(v) => onEdit((a) => (a.delay = int(v, 0, 900)))} />
        <NumField label="warm-up (s)" value={spec.warmup} max={900} onChange={(v) => onEdit((a) => (a.warmup = int(v, 0, 900)))} />
        <NumField label="scale-in window (s)" value={spec.scaleInWindow} step={30} max={3600} onChange={(v) => onEdit((a) => (a.scaleInWindow = int(v, 0, 3600)))} />
      </div>
    </div>
  );
}

/** Primary + read replicas of a component (ARCH §4, D2d2). Each replica is the servers x μ above. */
function ReplicationFields({ spec, onEdit }: { spec: ReplicaSetSpec; onEdit: (f: (r: ReplicaSetSpec) => void) => void }) {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const crash = spec.crashAt?.[0];
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="replication-fields">
      <label className="flex min-w-0 flex-col gap-1 text-xs">
        <span className="opacity-75">replication</span>
        <select
          className="min-h-11 w-full min-w-0 rounded border-2 border-[#060d20] bg-[#071027] px-2 font-mono text-sm text-sky-100"
          value={spec.mode ?? "async"}
          onChange={(e) => onEdit((r) => (r.mode = e.target.value as ReplicaSetSpec["mode"]))}
        >
          <option value="async">Async (may lose writes)</option>
          <option value="semi-sync">Semi-sync (+2d commit)</option>
        </select>
      </label>
      <p className="my-2 text-xs opacity-75">
        A primary plus replicas, each the servers × μ above. Writes and pinned reads go to the primary; other reads spread over the replicas, which also spend one apply thread on every write. Stale share over Zipf({spec.zipf}) keys.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumField label="replicas" value={spec.replicas} min={1} max={16} onChange={(v) => onEdit((r) => (r.replicas = clamp(Math.round(v), 1, 16)))} />
        <NumField label="read share" value={spec.readShare} step={0.05} max={1} onChange={(v) => onEdit((r) => (r.readShare = clamp(v, 0, 1)))} />
        <NumField label="reads pinned to primary" value={spec.primaryReads} step={0.1} max={1} onChange={(v) => onEdit((r) => (r.primaryReads = clamp(v, 0, 1)))} />
        <NumField label="apply μa (writes/s)" value={spec.applyRate} step={10} min={1} onChange={(v) => onEdit((r) => (r.applyRate = Math.max(1, v)))} />
        <NumField label="ship delay d (ms)" value={+(spec.shipDelay * 1000).toFixed(3)} step={10} onChange={(v) => onEdit((r) => (r.shipDelay = Math.max(0, v) / 1000))} />
        <NumField label="crash at s (-1 off)" value={crash ?? -1} min={-1} onChange={(v) => onEdit((r) => (r.crashAt = v < 0 ? [] : [Math.round(v)]))} />
        <NumField label="detect (s)" value={spec.detectSeconds} max={600} onChange={(v) => onEdit((r) => (r.detectSeconds = clamp(Math.round(v), 0, 600)))} />
        <NumField label="promote (s)" value={spec.promoteSeconds} max={600} onChange={(v) => onEdit((r) => (r.promoteSeconds = clamp(Math.round(v), 0, 600)))} />
      </div>
    </div>
  );
}

const STRATEGY_LABELS: Record<ShardingSpec["strategy"], string> = {
  mod: "Hash mod N",
  ring: "Consistent-hash ring",
  rendezvous: "Rendezvous (HRW)",
};

/** Sharded store (ARCH §4, D3b). Each shard is the servers x μ above, with its own queue. */
function ShardingFields({ spec, capacity, onEdit }: { spec: ShardingSpec; capacity: number; onEdit: (f: (r: ShardingSpec) => void) => void }) {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const add = spec.changes?.find((c) => c.action === "add")?.at;
  // Keep copy work within the validated budget (half a shard) when the rate or cost is edited.
  const maxRate = spec.migrationCost > 0 ? (0.5 * capacity) / spec.migrationCost : 1e6;
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="sharding-fields">
      <label className="flex min-w-0 flex-col gap-1 text-xs">
        <span className="opacity-75">placement</span>
        <select
          className="min-h-11 w-full min-w-0 rounded border-2 border-[#060d20] bg-[#071027] px-2 font-mono text-sm text-sky-100"
          value={spec.strategy}
          onChange={(e) => onEdit((r) => (r.strategy = e.target.value as ShardingSpec["strategy"]))}
        >
          {SHARD_STRATEGIES.map((st) => (
            <option key={st} value={st}>
              {STRATEGY_LABELS[st]}
            </option>
          ))}
        </select>
      </label>
      <p className="my-2 text-xs opacity-75">
        Shards, each the servers × μ above with its own queue. A shard gets the summed popularity of its keys (Zipf({spec.zipf}) over {spec.keys} keys), so a hot key makes a hot shard. Adding a shard copies the keys that change owner at the copy rate, costing work on both ends.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumField label="shards" value={spec.shards} min={1} max={32} onChange={(v) => onEdit((r) => (r.shards = clamp(Math.round(v), 1, 32)))} />
        <NumField label="tokens per shard" value={spec.vnodes} min={1} max={1024} onChange={(v) => onEdit((r) => (r.vnodes = clamp(Math.round(v), 1, 1024)))} />
        <NumField label="zipf s" value={spec.zipf} step={0.1} max={3} onChange={(v) => onEdit((r) => (r.zipf = clamp(v, 0, 3)))} />
        <NumField label="add a shard at s (-1 off)" value={add ?? -1} min={-1} onChange={(v) => onEdit((r) => (r.changes = v < 0 ? [] : [{ at: Math.round(v), action: "add" }]))} />
        <NumField label="copy rate (keys/s)" value={spec.migrationRate} step={50} min={1} onChange={(v) => onEdit((r) => (r.migrationRate = clamp(v, 1, maxRate)))} />
        <NumField label="copy cost (req per key)" value={spec.migrationCost} step={0.1} onChange={(v) => onEdit((r) => (r.migrationCost = clamp(v, 0, (0.5 * capacity) / r.migrationRate)))} />
      </div>
    </div>
  );
}

/** Leaderless store (ARCH §4, D3c2). Each node is the servers x μ above and holds every key. */
function QuorumFields({ spec, onEdit }: { spec: QuorumStoreSpec; onEdit: (f: (q: QuorumStoreSpec) => void) => void }) {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const outage = (k: number) => spec.outages?.[k];
  const setOutage = (k: number, field: "at" | "recoverAt", v: number) =>
    onEdit((q) => {
      const list = [...(q.outages ?? [])];
      const cur = list[k] ?? { node: k, at: -1 };
      const next = { ...cur, node: Math.min(k, q.n - 1), [field]: Math.round(v) };
      if (next.at < 0) {
        list.splice(k, 1);
      } else {
        if (next.recoverAt !== undefined && (next.recoverAt < 0 || next.recoverAt <= next.at)) delete next.recoverAt;
        list[k] = next;
      }
      q.outages = list.filter(Boolean);
    });
  const overlap = spec.r + spec.w > spec.n;
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="quorum-fields">
      <p className="mb-2 text-xs opacity-75">
        N nodes, each the servers × μ above, every key on every node. A write goes to all live nodes and waits for W acks; a read asks R nodes and waits for all R. Stale share over Zipf({spec.zipf}) keys.{" "}
        <span className={overlap ? "text-lime-300" : "text-amber-300"}>
          R + W = {spec.r + spec.w} {overlap ? ">" : "≤"} N = {spec.n}: {overlap ? "every read meets the latest write" : "a read can miss the latest write"}.
        </span>
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumField label="nodes N" value={spec.n} min={1} max={9} onChange={(v) => onEdit((q) => {
          q.n = clamp(Math.round(v), 1, 9);
          q.r = Math.min(q.r, q.n);
          q.w = Math.min(q.w, q.n);
          q.outages = (q.outages ?? []).filter((o) => o.node < q.n);
        })} />
        <NumField label="read quorum R" value={spec.r} min={1} max={spec.n} onChange={(v) => onEdit((q) => (q.r = clamp(Math.round(v), 1, q.n)))} />
        <NumField label="write quorum W" value={spec.w} min={1} max={spec.n} onChange={(v) => onEdit((q) => (q.w = clamp(Math.round(v), 1, q.n)))} />
        <NumField label="read share" value={spec.readShare} step={0.05} max={1} onChange={(v) => onEdit((q) => (q.readShare = clamp(v, 0, 1)))} />
        <NumField label="network d (ms)" value={+(spec.networkDelay * 1000).toFixed(3)} step={5} onChange={(v) => onEdit((q) => (q.networkDelay = Math.max(0, v) / 1000))} />
        <NumField label="zipf s" value={spec.zipf} step={0.1} max={3} onChange={(v) => onEdit((q) => (q.zipf = clamp(v, 0, 3)))} />
        <NumField label="node 1 down at s (-1 off)" value={outage(0)?.at ?? -1} min={-1} onChange={(v) => setOutage(0, "at", v)} />
        <NumField label="node 1 back at s (-1 never)" value={outage(0)?.recoverAt ?? -1} min={-1} onChange={(v) => setOutage(0, "recoverAt", v)} />
      </div>
    </div>
  );
}

/** Message queue (ARCH §4, D3d2). The servers above are consumers; μ is deliveries per consumer. */
function QueueFields({ spec, onEdit }: { spec: QueueSpec; onEdit: (f: (q: QueueSpec) => void) => void }) {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const pause = spec.pauses?.[0];
  const setPause = (field: "at" | "until", v: number) =>
    onEdit((q) => {
      const cur = q.pauses?.[0] ?? { at: -1, until: -1 };
      const next = { ...cur, [field]: Math.round(v) };
      if (next.at < 0) q.pauses = [];
      else q.pauses = [{ at: next.at, until: Math.max(next.at + 1, next.until) }];
    });
  const dlq = spec.retry.maxAttempts !== Infinity;
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="queue-fields">
      <p className="mb-2 text-xs opacity-75">
        The servers above are consumers. A publish succeeds once stored; failed attempts wait out a backoff and rejoin the tail.{" "}
        <span className={dlq ? "text-lime-300" : "text-amber-300"}>
          {dlq ? `After ${spec.retry.maxAttempts} attempts a message goes to the DLQ.` : "No DLQ: poison messages are retried forever."}
        </span>
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumField label="poison share" value={spec.failure.poisonShare} step={0.005} max={1} onChange={(v) => onEdit((q) => (q.failure.poisonShare = clamp(v, 0, 1)))} />
        <NumField label="transient failure" value={spec.failure.transientFailure} step={0.01} max={0.95} onChange={(v) => onEdit((q) => (q.failure.transientFailure = clamp(v, 0, 0.95)))} />
        <NumField label="max attempts (0 = no DLQ)" value={dlq ? spec.retry.maxAttempts : 0} max={64} onChange={(v) => onEdit((q) => (q.retry.maxAttempts = Math.round(v) <= 0 ? Infinity : clamp(Math.round(v), 1, 64)))} />
        <NumField label="first backoff (s)" value={spec.retry.backoffBase} step={0.5} onChange={(v) => onEdit((q) => {
          q.retry.backoffBase = Math.max(0, v);
          q.retry.backoffCap = Math.max(q.retry.backoffCap, q.retry.backoffBase);
        })} />
        <NumField label="backoff factor" value={spec.retry.backoffFactor} step={0.5} min={1} onChange={(v) => onEdit((q) => (q.retry.backoffFactor = Math.max(1, v)))} />
        <NumField label="backoff cap (s)" value={spec.retry.backoffCap} step={5} onChange={(v) => onEdit((q) => (q.retry.backoffCap = Math.max(q.retry.backoffBase, v)))} />
        <NumField label="pause at s (-1 off)" value={pause?.at ?? -1} min={-1} onChange={(v) => setPause("at", v)} />
        <NumField label="resume at s" value={pause?.until ?? -1} min={-1} onChange={(v) => setPause("until", v)} />
      </div>
    </div>
  );
}

type LimiterKind = "off" | TickLimiter["kind"];

/**
 * Rate limiter in front of a component (ARCH §4, D3e3a). Shown for components whose preset has one,
 * so it can be switched off to compare; switching back restores a token bucket.
 */
function RateLimitFields({ spec, onSet }: { spec: RateLimitSpec | undefined; onSet: (next: RateLimitSpec | undefined) => void }) {
  const l = spec?.limiter;
  const clampInt = (v: number) => Math.min(MAX_TICK_LIMIT, Math.max(1, Math.round(v)));
  const setKind = (kind: LimiterKind) => {
    if (kind === "off") onSet(undefined);
    else if (kind === "tokenBucket") onSet({ limiter: { kind, capacity: 200, refillRate: 360 } });
    else onSet({ limiter: { kind, limit: 360, window: 1 } });
  };
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="rate-limit-fields">
      <label className="flex flex-col gap-1 text-xs">
        <span className="opacity-75">rate limiter (excess gets an instant 429)</span>
        <select
          className="min-h-11 rounded border-2 border-[#060d20] bg-[#071027] px-2 text-sm text-sky-100"
          value={l?.kind ?? "off"}
          onChange={(e) => setKind(e.target.value as LimiterKind)}
        >
          <option value="off">off</option>
          <option value="tokenBucket">token bucket</option>
          <option value="fixedWindow">fixed window</option>
        </select>
      </label>
      {l?.kind === "tokenBucket" && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <NumField label="refill (tokens/s)" value={l.refillRate} step={10} min={1} onChange={(v) => onSet({ ...spec, limiter: { ...l, refillRate: Math.min(1e6, Math.max(1, v)) } })} />
          <NumField label="bucket size (burst)" value={l.capacity} step={50} min={1} max={MAX_TICK_LIMIT} onChange={(v) => onSet({ ...spec, limiter: { ...l, capacity: clampInt(v) } })} />
        </div>
      )}
      {l?.kind === "fixedWindow" && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <NumField label="limit per window" value={l.limit} step={10} min={1} max={MAX_TICK_LIMIT} onChange={(v) => onSet({ ...spec, limiter: { ...l, limit: clampInt(v) } })} />
          <NumField label="window (s)" value={l.window} min={1} max={60} onChange={(v) => onSet({ ...spec, limiter: { ...l, window: Math.min(60, Math.max(1, Math.round(v))) } })} />
        </div>
      )}
      <p className="mt-2 text-xs opacity-75">
        Fluid bucket or window carried between seconds, scaled by the exact Poisson admission at each second&apos;s rate, so random clumping still costs a few requests below the limit.
      </p>
    </div>
  );
}

/**
 * CDN tiers (ARCH §4, D3e3b): TTL, the origin shield and when everything is purged. The purge time
 * is a single field (empty = none) to keep the panel small; the model takes a list.
 */
function CdnFields({ spec, onEdit }: { spec: CdnSpec; onEdit: (f: (c: CdnSpec) => void) => void }) {
  return (
    <div className="mt-2 border-t-2 border-[#060d20] pt-2" data-testid="cdn-fields">
      <p className="text-xs opacity-75">CDN: {spec.regions.map((r) => `${r.name} ${Math.round(r.share * 100)} %`).join(", ")}; {spec.keys.toLocaleString("en-US")} objects</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {spec.policy === "ttl" ? (
          <NumField label="TTL (s, max-age)" value={spec.ttl} step={10} min={1} onChange={(v) => onEdit((c) => (c.ttl = Math.max(1, v)))} />
        ) : (
          <NumField label="objects per edge" value={spec.edgeCapacity} step={100} onChange={(v) => onEdit((c) => (c.edgeCapacity = Math.max(0, Math.round(v))))} />
        )}
        <NumField label="locality (0-1)" value={spec.locality} step={0.1} max={1} onChange={(v) => onEdit((c) => (c.locality = Math.min(1, Math.max(0, v))))} />
        <NumField
          label="purge at (s, 0 = none)"
          value={spec.purgeAt[0] ?? 0}
          step={10}
          onChange={(v) => onEdit((c) => (c.purgeAt = v > 0 ? [Math.round(v)] : []))}
        />
        <label className="flex min-h-11 items-center gap-2 text-xs">
          <input type="checkbox" className="h-5 w-5" checked={spec.shield} onChange={(e) => onEdit((c) => (c.shield = e.target.checked))} />
          <span>origin shield</span>
        </label>
      </div>
      <p className="mt-2 text-xs opacity-75">
        Edge hit ratios from the exact TTL renewal model at each second&apos;s regional rates; after a purge an edge holds an object once its region has asked for it, so the origin pays one fetch per object (per region with no shield).
      </p>
    </div>
  );
}

/** Simulator playground (ARCH §4): pick a preset, edit it, and watch the fluid tick model react. */
export default function SimPage() {
  const [presetId, setPresetId] = useState(PRESETS[0].id);
  const [scenario, setScenario] = useState<Scenario>(() => cloneScenario(PRESETS[0]));
  const [result, setResult] = useState<{ run: ScenarioRun; ms: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const r = await simulateInWorker(scenario);
      if (!isLatest(r)) return;
      if (r.ok) {
        setResult({ run: r.run, ms: r.ms });
        setError(null);
      } else setError(r.error);
    }, 120);
    return () => clearTimeout(timer);
  }, [scenario]);

  const edit = (f: (s: Scenario) => void) =>
    setScenario((prev) => {
      const next = cloneScenario(prev);
      f(next);
      return next;
    });

  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPresetId(id);
    setScenario(cloneScenario(p));
  };

  const charts = useMemo(() => {
    if (!result) return null;
    const s = result.run.series;
    const ids = Object.keys(s.nodes);
    const rho: ChartLine[] = ids.map((id, i) => ({ label: id, color: NODE_COLORS[i % NODE_COLORS.length], values: s.nodes[id].rho }));
    const instances: ChartLine[] = Object.entries(s.instanceRho).flatMap(([id, perInstance]) =>
      perInstance.map((values, k) => ({
        label: s.sharding[id] ? `${id} shard ${k + 1}` : s.quorum[id] ? `${id} node ${k + 1}` : `${id} #${k + 1}`,
        color: NODE_COLORS[k % NODE_COLORS.length],
        values,
      })),
    );
    const quorumStore = Object.keys(s.quorum).length > 0;
    const opLatency: ChartLine[] = Object.entries(s.quorum).flatMap(([id, q]) => [
      { label: `${id} read`, color: "#7dd3fc", values: q.readMs },
      { label: `${id} write`, color: "#fbbf24", values: q.writeMs },
    ]);
    const failedOps: ChartLine[] = Object.entries(s.quorum).flatMap(([id, q]) => [
      { label: `${id} reads`, color: "#7dd3fc", values: q.failedReads },
      { label: `${id} writes`, color: "#f87171", values: q.failedWrites },
    ]);
    const quorumStale: ChartLine[] = Object.entries(s.quorum).map(([id, q], i) => ({ label: id, color: NODE_COLORS[(i + 3) % NODE_COLORS.length], values: q.staleShare }));
    const sharded = Object.keys(s.sharding).length > 0;
    const hotShare: ChartLine[] = Object.entries(s.sharding).flatMap(([id, h]) => [
      { label: `${id} fair (1/N)`, color: "#e6edff", values: h.fairShare, dashed: true },
      { label: `${id} hottest`, color: "#f87171", values: h.hottestShare },
    ]);
    const copying: ChartLine[] = Object.entries(s.sharding).map(([id, h], i) => ({ label: id, color: NODE_COLORS[(i + 2) % NODE_COLORS.length], values: h.remaining }));
    const scaling: ChartLine[] = Object.entries(s.scaling).flatMap(([id, f]) => [
      { label: `${id} needed`, color: "#e6edff", values: f.needed, dashed: true },
      { label: `${id} paid`, color: "#fbbf24", values: f.instances },
      { label: `${id} serving`, color: "#a3e635", values: f.effective },
    ]);
    const lag: ChartLine[] = Object.entries(s.replication).flatMap(([id, r]) => [
      { label: `${id} p95`, color: "#f472b6", values: r.p95LagMs, dashed: true },
      { label: `${id} mean`, color: "#fbbf24", values: r.lagMs },
    ]);
    const stale: ChartLine[] = Object.entries(s.replication).map(([id, r], i) => ({ label: id, color: NODE_COLORS[(i + 3) % NODE_COLORS.length], values: r.staleShare }));
    const queueDepth: ChartLine[] = Object.entries(s.queue).flatMap(([id, q]) => [
      { label: `${id} ready`, color: "#7dd3fc", values: q.ready },
      { label: `${id} in backoff`, color: "#fbbf24", values: q.delayed },
    ]);
    const queueAge: ChartLine[] = Object.entries(s.queue).map(([id, q], i) => ({ label: `${id} oldest`, color: NODE_COLORS[(i + 3) % NODE_COLORS.length], values: q.oldestAge }));
    const queueFlow: ChartLine[] = Object.entries(s.queue).flatMap(([id, q]) => [
      { label: `${id} succeeded`, color: "#a3e635", values: q.succeeded },
      { label: `${id} retried`, color: "#fbbf24", values: q.retried },
      { label: `${id} to DLQ`, color: "#f87171", values: q.deadLettered },
    ]);
    const limiterFlow: ChartLine[] = Object.entries(s.rateLimit).flatMap(([id, g]) => [
      { label: `${id} reaching`, color: "#e6edff", values: g.offered, dashed: true },
      { label: `${id} admitted`, color: "#a3e635", values: g.admitted },
      { label: `${id} 429s`, color: "#f87171", values: g.rejected },
    ]);
    const limiterLeft: ChartLine[] = Object.entries(s.rateLimit).map(([id, g], i) => ({ label: id, color: NODE_COLORS[(i + 1) % NODE_COLORS.length], values: g.remaining }));
    const cdnHit: ChartLine[] = Object.entries(s.cdn).flatMap(([id, k]) => [
      ...k.regionHit.map((values, j) => ({ label: `${k.regions[j]} edge`, color: NODE_COLORS[j % NODE_COLORS.length], values })),
      { label: "shield (of edge misses)", color: "#e6edff", values: k.shieldHit, dashed: true },
    ]);
    const cdnOrigin: ChartLine[] = Object.entries(s.cdn).map(([id, k], i) => ({ label: `${id} to origin`, color: NODE_COLORS[(i + 5) % NODE_COLORS.length], values: k.originRate }));
    return { s, cdnHit, cdnOrigin, limiterFlow, limiterLeft, queueDepth, queueAge, queueFlow, rho, instances, sharded, quorumStore, opLatency, failedOps, quorumStale, hotShare, copying, scaling, lag, stale };
  }, [result]);

  const sum = result?.run.summary;
  const lesson = PRESETS.find((p) => p.id === presetId)?.lesson;

  return (
    <main className="blueprint-grid min-h-dvh">
      <div className="mx-auto max-w-5xl space-y-4 p-4">
        <header>
          <h1 className="font-display text-2xl text-sky-200">/dev/sim</h1>
          <p className="text-sm opacity-80">
            Fluid tick model playground: one tick is one simulated second, each component an M/M/c queue with backlog, timeouts and retries. Runs in a Web Worker. All numbers are illustrative model outputs, not measurements.
          </p>
        </header>

        <nav className="flex flex-wrap gap-2" aria-label="Presets">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className={`px-btn px-3 text-sm ${p.id === presetId ? "px-btn-primary" : ""}`} aria-pressed={p.id === presetId} onClick={() => pick(p.id)}>
              {p.name}
            </button>
          ))}
        </nav>
        {lesson && <p className="panel p-3 text-sm" data-testid="lesson">{lesson}</p>}

        {error && (
          <p role="alert" className="panel p-3 text-sm text-red-300">
            {error}
          </p>
        )}

        {sum && (
          <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="summary">
            <Stat label="Success" value={`${(sum.successRatio * 100).toFixed(1)} %`} warn={sum.successRatio < 0.99} />
            <Stat label="Unhealthy seconds" value={`${sum.unhealthyTicks}`} warn={sum.unhealthyTicks > 0} />
            <Stat label="Peak backlog" value={`${Math.round(sum.peakBacklog)}`} warn={sum.peakBacklog > 0} />
            <Stat label="Peak latency" value={`${sum.peakLatencyMs.toFixed(0)} ms`} />
            <Stat label={`Hottest: ${sum.hottest.id}`} value={`ρ ${sum.hottest.rho.toFixed(2)}`} warn={sum.hottest.rho >= 1} />
            {sum.instanceSeconds !== null ? (
              <Stat label="Instance-seconds" value={`${Math.round(sum.instanceSeconds)}`} />
            ) : sum.hottestInstance ? (
              <Stat
                label={
                  sum.sharding
                    ? `Hottest shard: ${sum.hottestInstance.id} ${sum.hottestInstance.index + 1}`
                    : sum.quorum
                      ? `Busiest node: ${sum.hottestInstance.id} ${sum.hottestInstance.index + 1}`
                      : `Hottest instance: ${sum.hottestInstance.id} #${sum.hottestInstance.index + 1}`
                } value={`ρ ${sum.hottestInstance.rho.toFixed(2)}`} warn={sum.hottestInstance.rho >= 1} />
            ) : (
              <Stat label="Worker run" value={`${result.ms.toFixed(1)} ms`} />
            )}
            {sum.replication && (
              <>
                <Stat label="Stale replica reads" value={`${(sum.replication.staleShare * 100).toFixed(1)} %`} warn={sum.replication.staleShare > 0.05} />
                <Stat label="Peak replica lag" value={sum.replication.peakLagMs >= 1000 ? `${(sum.replication.peakLagMs / 1000).toFixed(1)} s` : `${sum.replication.peakLagMs.toFixed(0)} ms`} warn={sum.replication.peakLagMs >= 1000} />
                <Stat label="Writes lost (expected)" value={sum.replication.lostWrites.toFixed(1)} warn={sum.replication.lostWrites > 0} />
                <Stat label="No writable primary" value={`${sum.replication.writeOutageSeconds} s`} warn={sum.replication.writeOutageSeconds > 0} />
              </>
            )}
            {sum.quorum && (
              <>
                <Stat label="Stale reads" value={`${(sum.quorum.staleShare * 100).toFixed(1)} %`} warn={sum.quorum.staleShare > 0.01} />
                <Stat label="Mean read / write" value={`${sum.quorum.meanReadMs.toFixed(0)} / ${sum.quorum.meanWriteMs.toFixed(0)} ms`} />
                <Stat label="No read quorum" value={`${sum.quorum.readOutageSeconds} s`} warn={sum.quorum.readOutageSeconds > 0} />
                <Stat label="No write quorum" value={`${sum.quorum.writeOutageSeconds} s`} warn={sum.quorum.writeOutageSeconds > 0} />
              </>
            )}
            {sum.cdn && (
              <>
                <Stat label="Kept off origin" value={`${(sum.cdn.offload * 100).toFixed(1)} %`} />
                <Stat label="Peak to origin" value={`${Math.round(sum.cdn.peakOriginRate)}/s`} />
                <Stat label="Refilling" value={`${sum.cdn.warmingSeconds} s`} warn={sum.cdn.warmingSeconds > 0} />
              </>
            )}
            {sum.rateLimit && (
              <>
                <Stat label="Rejected (429)" value={`${Math.round(sum.rateLimit.rejected)}`} warn={sum.rateLimit.rejected > 0} />
                <Stat label="Limiting" value={`${sum.rateLimit.limitingSeconds} s`} warn={sum.rateLimit.limitingSeconds > 0} />
                <Stat label="Peak admitted" value={`${Math.round(sum.rateLimit.peakAdmitted)}/s`} />
              </>
            )}
            {sum.queue && (
              <>
                <Stat label="Peak queue / oldest" value={`${Math.round(sum.queue.peakReady)} / ${sum.queue.peakAge} s`} warn={sum.queue.peakAge > 10} />
                <Stat label="Publishes rejected" value={`${Math.round(sum.queue.rejected)}`} warn={sum.queue.rejected > 0} />
                <Stat label="Retries / to DLQ" value={`${Math.round(sum.queue.retried)} / ${Math.round(sum.queue.deadLettered)}`} warn={sum.queue.deadLettered > 0} />
                <Stat label="Mean publish → done" value={sum.queue.meanEndToEndMs >= 1000 ? `${(sum.queue.meanEndToEndMs / 1000).toFixed(1)} s` : `${sum.queue.meanEndToEndMs.toFixed(0)} ms`} />
              </>
            )}
            {sum.sharding && (
              <>
                <Stat label="Peak imbalance (hottest × N)" value={`${sum.sharding.peakImbalance.toFixed(2)}×`} warn={sum.sharding.peakImbalance > 1.25} />
                <Stat label="Keys copied" value={`${Math.round(sum.sharding.keysMoved)}`} />
                <Stat label="Rebalancing" value={`${sum.sharding.rebalanceSeconds} s`} warn={sum.sharding.rebalanceSeconds > 20} />
              </>
            )}
          </section>
        )}

        {charts && (
          <section className="grid gap-3 md:grid-cols-2">
            <PixelChart
              testId="chart-throughput"
              title="Throughput"
              unit="req/s"
              lines={[
                { label: "offered", color: "#e6edff", values: charts.s.offered, dashed: true },
                { label: "goodput", color: "#a3e635", values: charts.s.goodput },
                { label: "errors", color: "#f87171", values: charts.s.errors },
              ]}
            />
            <PixelChart testId="chart-latency" title="Mean latency" unit="ms" lines={[{ label: "end to end", color: "#fbbf24", values: charts.s.latencyMs }]} />
            <PixelChart testId="chart-rho" title="Utilisation ρ" unit="arrivals / capacity" lines={charts.rho} reference={{ value: 1, label: "ρ = 1" }} />
            {charts.instances.length > 0 && (
              <PixelChart
                testId="chart-instances"
                title={charts.sharded ? "Utilisation per shard" : charts.quorumStore ? "Utilisation per node" : "Utilisation per instance"}
                unit={charts.sharded ? "(arrivals + copy work) / shard capacity" : charts.quorumStore ? "(writes + R/L of reads) / node capacity" : "arrivals / instance capacity"}
                lines={charts.instances}
                reference={{ value: 1, label: "ρ = 1" }}
              />
            )}
            {charts.scaling.length > 0 && (
              <PixelChart testId="chart-scaling" title="Fleet size" unit="instances; serving counts warm-up as a fraction" lines={charts.scaling} />
            )}
            {charts.opLatency.length > 0 && <PixelChart testId="chart-quorum-latency" title="Read and write latency" unit="ms, waiting for R of R and W of L replies" lines={charts.opLatency} />}
            {charts.failedOps.length > 0 && <PixelChart testId="chart-quorum-failed" title="Failed operations" unit="per second, no quorum or dropped replies" lines={charts.failedOps} />}
            {charts.quorumStale.length > 0 && <PixelChart testId="chart-quorum-stale" title="Stale reads" unit="share of successful reads" lines={charts.quorumStale} />}
            {charts.cdnHit.length > 0 && <PixelChart testId="chart-cdn-hit" title="CDN hit ratios" unit="edge hits by region, and the shield's share of edge misses" lines={charts.cdnHit} max={1} />}
            {charts.cdnOrigin.length > 0 && <PixelChart testId="chart-cdn-origin" title="Origin fetches" unit="req/s that missed every tier" lines={charts.cdnOrigin} />}
            {charts.limiterFlow.length > 0 && <PixelChart testId="chart-rate-limit" title="Rate limiter" unit="req/s reaching it, admitted, and rejected with a 429" lines={charts.limiterFlow} />}
            {charts.limiterLeft.length > 0 && <PixelChart testId="chart-rate-limit-left" title="Tokens left" unit="in the bucket, or quota left in the window" lines={charts.limiterLeft} />}
            {charts.queueDepth.length > 0 && <PixelChart testId="chart-queue-depth" title="Messages waiting" unit="ready in the queue, and waiting out a retry backoff" lines={charts.queueDepth} />}
            {charts.queueAge.length > 0 && <PixelChart testId="chart-queue-age" title="Oldest ready message" unit="seconds waited (consumer lag)" lines={charts.queueAge} />}
            {charts.queueFlow.length > 0 && <PixelChart testId="chart-queue-flow" title="Consumer outcomes" unit="messages per second" lines={charts.queueFlow} />}
            {charts.hotShare.length > 0 && <PixelChart testId="chart-hot-share" title="Hottest shard's share" unit="share of all requests" lines={charts.hotShare} max={0.5} />}
            {charts.copying.length > 0 && <PixelChart testId="chart-copying" title="Keys left to copy" unit="keys, during a rebalance" lines={charts.copying} />}
            {charts.lag.length > 0 && <PixelChart testId="chart-lag" title="Replication lag" unit="ms, commit to visible on a replica" lines={charts.lag} />}
            {charts.stale.length > 0 && <PixelChart testId="chart-stale" title="Stale replica reads" unit="share of replica reads" lines={charts.stale} max={1} />}
            <PixelChart
              testId="chart-backlog"
              title="Backlog"
              unit="requests waiting"
              lines={Object.keys(charts.s.nodes).map((id, i) => ({ label: id, color: NODE_COLORS[i % NODE_COLORS.length], values: charts.s.nodes[id].backlog }))}
            />
            {Object.keys(charts.s.cacheHit).length > 0 && (
              <PixelChart
                testId="chart-cache"
                title="Cache hit ratio"
                unit="share of lookups"
                lines={Object.entries(charts.s.cacheHit).map(([key, values], i) => ({ label: key, color: NODE_COLORS[(i + 2) % NODE_COLORS.length], values }))}
                max={1}
              />
            )}
          </section>
        )}

        <section className="space-y-3">
          <h2 className="font-display text-lg text-sky-200">Components</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {scenario.topology.components.map((c, i) => (
              <fieldset key={c.id} className="panel p-3">
                <legend className="font-display px-1 text-sm" style={{ color: NODE_COLORS[i % NODE_COLORS.length] }}>
                  {c.id}
                  {c.id === scenario.topology.entry ? " (entry)" : ""}
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  {!c.balancer && (
                    <NumField label={c.autoscale ? "servers per instance" : c.replication || c.quorum ? "servers per node" : c.queue ? "consumers" : "servers c"} value={c.servers} min={c.replication ? 2 : 1} max={500} onChange={(v) => edit((s) => (s.topology.components[i].servers = Math.max(c.replication ? 2 : 1, Math.round(v))))} />
                  )}
                  {!c.balancer && (
                    <NumField label={c.queue ? "μ per consumer (msg/s)" : "μ per server (req/s)"} value={c.serviceRate} min={1} onChange={(v) => edit((s) => (s.topology.components[i].serviceRate = Math.max(1, v)))} />
                  )}
                  <NumField label="queue limit" value={c.queueLimit} step={50} onChange={(v) => edit((s) => (s.topology.components[i].queueLimit = Math.max(0, v)))} />
                  {!c.queue && <NumField label="timeout (s)" value={c.timeout} step={0.5} min={0.1} onChange={(v) => edit((s) => (s.topology.components[i].timeout = Math.max(0.1, v)))} />}
                </div>
                {c.autoscale && <AutoscaleFields spec={c.autoscale} onEdit={(f) => edit((s) => f(s.topology.components[i].autoscale as AutoscaleSpec))} />}
                {c.sharding && <ShardingFields spec={c.sharding} capacity={c.servers * c.serviceRate} onEdit={(f) => edit((s) => f(s.topology.components[i].sharding as ShardingSpec))} />}
                {(c.rateLimit || PRESETS.find((p) => p.id === presetId)?.topology.components[i]?.rateLimit) && (
                  <RateLimitFields spec={c.rateLimit} onSet={(next) => edit((s) => (s.topology.components[i].rateLimit = next))} />
                )}
                {c.cdn && <CdnFields spec={c.cdn} onEdit={(f) => edit((s) => f(s.topology.components[i].cdn as CdnSpec))} />}
                {c.queue && <QueueFields spec={c.queue} onEdit={(f) => edit((s) => f(s.topology.components[i].queue as QueueSpec))} />}
                {c.quorum && <QuorumFields spec={c.quorum} onEdit={(f) => edit((s) => f(s.topology.components[i].quorum as QuorumStoreSpec))} />}
                {c.replication && <ReplicationFields spec={c.replication} onEdit={(f) => edit((s) => f(s.topology.components[i].replication as ReplicaSetSpec))} />}
                {c.balancer && <PoolFields pool={c.balancer} onEdit={(f) => edit((s) => f(s.topology.components[i].balancer as PoolSpec))} />}
              </fieldset>
            ))}
          </div>

          {scenario.topology.edges.length > 0 && (
            <>
              <h2 className="font-display text-lg text-sky-200">Calls</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {scenario.topology.edges.map((e, i) => (
                  <fieldset key={`${e.from}-${e.to}`} className="panel p-3">
                    <legend className="font-display px-1 text-sm">
                      {e.from} → {e.to}
                    </legend>
                    <div className="grid grid-cols-3 gap-2">
                      <NumField label="weight" value={e.weight} step={0.05} max={1} onChange={(v) => edit((s) => (s.topology.edges[i].weight = Math.min(1, Math.max(0, v))))} />
                      <NumField label="retries" value={e.retries} max={10} onChange={(v) => edit((s) => (s.topology.edges[i].retries = Math.min(10, Math.max(0, Math.round(v)))))} />
                      <NumField label="latency (ms)" value={+(e.latency * 1000).toFixed(3)} step={0.5} onChange={(v) => edit((s) => (s.topology.edges[i].latency = Math.max(0, v) / 1000))} />
                    </div>
                    {e.cache && <CacheFields cache={e.cache} onEdit={(f) => edit((s) => f(s.topology.edges[i].cache as CacheSpec))} />}
                  </fieldset>
                ))}
              </div>
            </>
          )}

          <h2 className="font-display text-lg text-sky-200">Traffic</h2>
          <fieldset className="panel p-3">
            <legend className="sr-only">Traffic steps</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {scenario.traffic.map((step, i) => (
                <div key={i} className="grid grid-cols-2 gap-2 sm:col-span-2">
                  <NumField label={`from (s)`} value={step.from} onChange={(v) => edit((s) => (s.traffic[i].from = Math.max(0, Math.round(v))))} />
                  <NumField label="rate (req/s)" value={step.rate} step={10} onChange={(v) => edit((s) => (s.traffic[i].rate = Math.max(0, v)))} />
                </div>
              ))}
              <div className="col-span-2">
                <NumField label="run length (s)" value={scenario.seconds} step={10} min={10} max={3600} onChange={(v) => edit((s) => (s.seconds = Math.min(3600, Math.max(10, Math.round(v)))))} />
              </div>
            </div>
          </fieldset>
        </section>
      </div>
    </main>
  );
}
