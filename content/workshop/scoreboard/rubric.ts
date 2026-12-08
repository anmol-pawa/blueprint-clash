import type { Responsibility } from "@/lib/workshop/types";

export const rubric: Responsibility[] = [
  { id: "res-facade", text: "Exposes the public calls, checks them in the documented order and sequences the collaborators; no cricket arithmetic of its own", phase: "base", owners: ["MatchImpl", "Scoreboard", "MatchService", "MatchFacade", "ScoringService", "CricketMatch"] },
  { id: "res-rules", text: "Knows, for one delivery, what it is worth to the team, the batter and the bowler, whether it is a legal ball, whether it was faced and whether the batters crossed", phase: "base", owners: ["DeliveryRules", "BallRules", "Laws", "ScoringRules", "DeliveryScorer", "BallScorer"] },
  { id: "res-lineup", text: "Owns the two teams and their batting orders, and which team a player is in", phase: "base", owners: ["Lineup", "Teams", "Roster", "Squad", "TeamSheet", "PlayerRegistry"] },
  { id: "res-innings", text: "Keeps one innings: its score, the batters' cards, who is at which end, and who comes in next", phase: "base", owners: ["Innings", "InningsState", "BattingInnings", "InningsScore", "InningsCard", "BattingCard"] },
  { id: "res-state", text: "Folds deliveries into the match (innings changes, all out, chase, result) and RETURNS the events they caused instead of sending them", phase: "base", owners: ["MatchState", "MatchEngine", "MatchProgress", "MatchReducer", "ScoreState", "MatchModel"] },
  { id: "res-hub", text: "The Observer subject: subscribes and unsubscribes listeners, holds them weakly, sends each event to every listener in order", phase: "base", owners: ["EventHub", "EventBus", "Publisher", "ScoreFeed", "ListenerRegistry", "Broadcaster"] },
  { id: "res-bowling", text: "Records who bowls the current and previous over and every bowler's figures (balls, runs conceded, wickets, maidens)", phase: "storm1", owners: ["BowlingFigures", "BowlingCard", "BowlerFigures", "BowlingStats", "BowlingRecord", "BowlerBook"] },
  { id: "res-rotation", text: "Decides who may bowl the next over (fielding side, not twice in a row, the over limit) as one rule object", phase: "storm1", owners: ["BowlerRotation", "BowlerRules", "BowlingRules", "BowlerPolicy", "BowlerSelector", "OverRules"] },
  { id: "res-log", text: "Keeps what the scorer recorded (bowler choices and deliveries) as the source of truth, drops the last ball and replays the rest without telling the listeners", phase: "storm2", owners: ["ActionLog", "ScorerLog", "BallLog", "DeliveryLog", "MatchLog", "ScoreJournal"] },
];
