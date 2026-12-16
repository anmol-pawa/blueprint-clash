// Review-conversation banks for the machine-coding mock (GDD §5.9), listed explicitly so the app bundle can import them.
import type { ReviewBank } from "@/lib/mock/types";
import { bank as lruBank } from "./lru-lfu-cache";
import { bank as rateLimiterBank } from "./rate-limiter";

export { genericQuestions } from "./generic";

export const REVIEW_BANKS: Record<string, ReviewBank> = {
  [lruBank.workshopId]: lruBank,
  [rateLimiterBank.workshopId]: rateLimiterBank,
};
