// Review-conversation banks for the machine-coding mock (GDD §5.9), listed explicitly so the app bundle can import them.
import type { ReviewBank } from "@/lib/mock/types";
import { bank as cardBank } from "./card-game";
import { bank as chessBank } from "./chess";
import { bank as foodBank } from "./food-delivery";
import { bank as hotelBank } from "./hotel-booking";
import { bank as loggerBank } from "./logger-framework";
import { bank as lruBank } from "./lru-lfu-cache";
import { bank as rateLimiterBank } from "./rate-limiter";
import { bank as rideBank } from "./ride-sharing";
import { bank as scoreboardBank } from "./scoreboard";
import { bank as cartBank } from "./shopping-cart";
import { bank as snakeBank } from "./snake-and-ladder";
import { bank as splitwiseBank } from "./splitwise";
import { bank as ticTacToeBank } from "./tic-tac-toe";
import { bank as ticketBank } from "./ticket-booking";

export { genericQuestions } from "./generic";

export const REVIEW_BANKS: Record<string, ReviewBank> = {
  [lruBank.workshopId]: lruBank,
  [rateLimiterBank.workshopId]: rateLimiterBank,
  [splitwiseBank.workshopId]: splitwiseBank,
  [ticketBank.workshopId]: ticketBank,
  [loggerBank.workshopId]: loggerBank,
  [snakeBank.workshopId]: snakeBank,
  [rideBank.workshopId]: rideBank,
  [foodBank.workshopId]: foodBank,
  [hotelBank.workshopId]: hotelBank,
  [cartBank.workshopId]: cartBank,
  [ticTacToeBank.workshopId]: ticTacToeBank,
  [chessBank.workshopId]: chessBank,
  [cardBank.workshopId]: cardBank,
  [scoreboardBank.workshopId]: scoreboardBank,
};
