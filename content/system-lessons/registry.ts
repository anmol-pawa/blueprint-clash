import type { SystemLesson } from "@/lib/lessons/system";
import { CACHE_CAVERNS_LESSONS } from "./cache-caverns";

/** System design lessons, in the order they are taught. Ids share one namespace with `content/lessons`. */
export const ALL_SYSTEM_LESSONS: readonly SystemLesson[] = [...CACHE_CAVERNS_LESSONS];

export function systemLessonById(id: string): SystemLesson | undefined {
  return ALL_SYSTEM_LESSONS.find((l) => l.id === id);
}
