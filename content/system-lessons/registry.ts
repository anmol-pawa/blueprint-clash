import type { SystemLesson } from "@/lib/lessons/system";
import { API_FORGE_LESSONS } from "./api-forge";
import { BALANCER_JUNCTION_LESSONS } from "./balancer-junction";
import { CACHE_CAVERNS_LESSONS } from "./cache-caverns";
import { CONSENSUS_CITADEL_LESSONS } from "./consensus-citadel";
import { DATA_VAULTS_LESSONS } from "./data-vaults";
import { MESSAGE_HARBOR_LESSONS } from "./message-harbor";
import { NETWORK_HEIGHTS_LESSONS } from "./network-heights";
import { OBSERVATORY_GATE_LESSONS } from "./observatory-gate";
import { PLATFORM_BADLANDS_LESSONS } from "./platform-badlands";
import { RELIABILITY_RAMPARTS_LESSONS } from "./reliability-ramparts";
import { REPLICATION_MIRRORS_LESSONS } from "./replication-mirrors";
import { SHARD_ARCHIPELAGO_LESSONS } from "./shard-archipelago";

/** System design lessons, in the order they are taught. Ids share one namespace with `content/lessons`. */
export const ALL_SYSTEM_LESSONS: readonly SystemLesson[] = [...NETWORK_HEIGHTS_LESSONS, ...BALANCER_JUNCTION_LESSONS, ...CACHE_CAVERNS_LESSONS, ...DATA_VAULTS_LESSONS, ...SHARD_ARCHIPELAGO_LESSONS, ...REPLICATION_MIRRORS_LESSONS, ...MESSAGE_HARBOR_LESSONS, ...API_FORGE_LESSONS, ...CONSENSUS_CITADEL_LESSONS, ...RELIABILITY_RAMPARTS_LESSONS, ...OBSERVATORY_GATE_LESSONS, ...PLATFORM_BADLANDS_LESSONS];

export function systemLessonById(id: string): SystemLesson | undefined {
  return ALL_SYSTEM_LESSONS.find((l) => l.id === id);
}
