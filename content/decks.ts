import type { Card } from "@/lib/battle/cards";
import type { BattleScene } from "@/lib/battle/scene";
import { OLD_TOWN_DECK } from "./cards/old-town";
import { SOLID_SQUARE_DECK } from "./cards/solid-square";
import { CREATIONAL_FOUNDRY_DECK } from "./cards/creational-foundry";
import { STRUCTURAL_BRIDGES_DECK } from "./cards/structural-bridges";
import { BEHAVIOURAL_THEATRE_DECK } from "./cards/behavioural-theatre";
import { MODELLING_DECK } from "./cards/modelling";
import { CONCURRENCY_DOCKS_DECK } from "./cards/concurrency-docks";
import { FERMI_NUMBERS_DECK } from "./cards/fermi-numbers";
import { BALANCER_JUNCTION_DECK } from "./cards/balancer-junction";
import { CACHE_CAVERNS_DECK } from "./cards/cache-caverns";
import { CONSENSUS_CITADEL_DECK } from "./cards/consensus-citadel";
import { DATA_VAULTS_DECK } from "./cards/data-vaults";
import { NETWORK_HEIGHTS_DECK } from "./cards/network-heights";
import { OBSERVATORY_GATE_DECK } from "./cards/observatory-gate";
import { PLATFORM_BADLANDS_DECK } from "./cards/platform-badlands";
import { SHARD_ARCHIPELAGO_DECK } from "./cards/shard-archipelago";
import { MESSAGE_HARBOR_DECK } from "./cards/message-harbor";
import { API_FORGE_DECK } from "./cards/api-forge";
import { RELIABILITY_RAMPARTS_DECK } from "./cards/reliability-ramparts";
import { REPLICATION_MIRRORS_DECK } from "./cards/replication-mirrors";

/** A district concept deck. Card ids are globally unique, so one SRS map serves every deck. */
export interface Deck {
  id: string;
  title: string;
  district: string;
  cards: Card[];
  /** Backdrop for this district's battles. */
  scene: BattleScene;
}

export const DECKS: readonly Deck[] = [
  { id: "old-town", title: "Old Town", district: "Foundations: classes, polymorphism, composition", cards: OLD_TOWN_DECK, scene: "old-town" },
  { id: "solid-square", title: "SOLID Square", district: "SRP, OCP, LSP, ISP, DIP and the supporting heuristics", cards: SOLID_SQUARE_DECK, scene: "solid-square" },
  // The Creational Foundry has no backdrop of its own yet; it borrows the marble hall until C5 art lands.
  { id: "creational-foundry", title: "Creational Foundry", district: "Factory Method, Abstract Factory, Builder, Prototype, Singleton, pools and DI", cards: CREATIONAL_FOUNDRY_DECK, scene: "foundry" },
  // The Structural Bridges have no backdrop of their own yet (C6d); the deck borrows the marble hall.
  { id: "structural-bridges", title: "Structural Bridges", district: "Adapter, Bridge, Composite, Decorator, Facade, Flyweight and Proxy", cards: STRUCTURAL_BRIDGES_DECK, scene: "bridges" },
  // Behavioural Theatre borrows the Bridges backdrop until its own scene lands (C7d).
  { id: "behavioural-theatre", title: "Behavioural Theatre", district: "Strategy to Iterator, Chain, Mediator, Memento, Visitor, Interpreter, Null Object and Specification", cards: BEHAVIOURAL_THEATRE_DECK, scene: "theatre" },
  // The Drafting Studio (L6) borrows the Old Town backdrop until it has its own art.
  { id: "modelling", title: "Drafting Studio", district: "Requirements to entities, class diagrams and state diagrams", cards: MODELLING_DECK, scene: "old-town" },
  { id: "concurrency-docks", title: "Concurrency Docks", district: "Threads, mutexes, condition variables, atomics, deadlock and thread pools", cards: CONCURRENCY_DOCKS_DECK, scene: "docks" },
  // The estimation district (H1) borrows the Foundry's furnaces until it has its own art (D7c, E1).
  { id: "fermi-numbers", title: "Numbers to Know", district: "Powers of two, conversions, latency and nines", cards: FERMI_NUMBERS_DECK, scene: "foundry" },
  { id: "network-heights", title: "Network Heights", district: "DNS, TCP and UDP, TLS, HTTP versions, live updates, CDNs, proxies and gateways", cards: NETWORK_HEIGHTS_DECK, scene: "heights" },
  { id: "balancer-junction", title: "Load Balancer Junction", district: "Layer 4 and 7, algorithms, health checks, sticky sessions, draining, regions and autoscaling", cards: BALANCER_JUNCTION_DECK, scene: "junction" },
  { id: "cache-caverns", title: "Cache Caverns", district: "Where to cache, write patterns, invalidation, stampedes, eviction and hit ratios", cards: CACHE_CAVERNS_DECK, scene: "caverns" },
  { id: "data-vaults", title: "Data Vaults", district: "Choosing a store, indexes, storage engines, transactions, data modelling and vector search", cards: DATA_VAULTS_DECK, scene: "vaults" },
  { id: "shard-archipelago", title: "Shard Archipelago", district: "Partition keys, consistent hashing, hot keys, cross-shard queries and resharding", cards: SHARD_ARCHIPELAGO_DECK, scene: "archipelago" },
  { id: "replication-mirrors", title: "Replication Mirrors", district: "Replication lag, failover, split brain, quorums, conflicts and consistency models", cards: REPLICATION_MIRRORS_DECK, scene: "mirrors" },
  { id: "message-harbor", title: "Message Harbor", district: "Queues, logs, delivery guarantees, retries, the outbox, sagas and streams", cards: MESSAGE_HARBOR_DECK, scene: "harbor" },
  { id: "api-forge", title: "API Forge", district: "Resources, errors, paging, idempotency keys, rate limits, sessions and tokens, webhooks and versions", cards: API_FORGE_DECK, scene: "forge" },
  { id: "consensus-citadel", title: "Consensus Citadel", district: "Failures, Raft, elections, clocks and order, locks and gossip, unique ids", cards: CONSENSUS_CITADEL_DECK, scene: "citadel" },
  { id: "reliability-ramparts", title: "Reliability Ramparts", district: "Timeouts, retries, circuit breakers, overload, redundancy and safe releases", cards: RELIABILITY_RAMPARTS_DECK, scene: "ramparts" },
  { id: "observatory-gate", title: "Observatory and Security Gate", district: "Metrics, logs and traces, alarms, incidents, access, secrets, abuse and privacy", cards: OBSERVATORY_GATE_DECK, scene: "observatory" },
  { id: "platform-badlands", title: "Platform Port and Big Data Badlands", district: "Splitting services, containers, costs, text search, places, sketches, batch and stream", cards: PLATFORM_BADLANDS_DECK, scene: "badlands" },
];

export const DEFAULT_DECK_ID = "old-town";

/** Looks a deck up by id; unknown or missing ids fall back to the default deck. */
export function getDeck(id: string | null | undefined): Deck {
  return DECKS.find((d) => d.id === id) ?? DECKS.find((d) => d.id === DEFAULT_DECK_ID)!;
}

/** The deck that drills a card topic prefix such as "H4.stampede", for the link at the end of a lesson. */
export function deckForTopic(prefix: string): Deck {
  return DECKS.find((d) => d.cards.some((c) => c.topic.startsWith(prefix))) ?? getDeck(null);
}

/** Reads `?deck=` from a location search string such as `?deck=solid-square`. */
export function deckIdFromSearch(search: string): string {
  return getDeck(new URLSearchParams(search).get("deck")).id;
}
