// Review-conversation banks for the machine-coding mock (GDD §5.9), listed explicitly so the app bundle can import them.
import type { ReviewBank } from "@/lib/mock/types";
import { bank as loggerBank } from "./logger-framework";
import { bank as lruBank } from "./lru-lfu-cache";
import { bank as rateLimiterBank } from "./rate-limiter";
import { bank as snakeBank } from "./snake-and-ladder";
import { bank as splitwiseBank } from "./splitwise";
import { bank as ticketBank } from "./ticket-booking";

export { genericQuestions } from "./generic";

export const REVIEW_BANKS: Record<string, ReviewBank> = {
  [lruBank.workshopId]: lruBank,
  [rateLimiterBank.workshopId]: rateLimiterBank,
  [splitwiseBank.workshopId]: splitwiseBank,
  [ticketBank.workshopId]: ticketBank,
  [loggerBank.workshopId]: loggerBank,
  [snakeBank.workshopId]: snakeBank,
};
