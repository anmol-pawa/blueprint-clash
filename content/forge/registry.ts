import type { Scenario } from "@/lib/forge/types";
import { chat } from "./chat";
import { liveStream } from "./live-stream";
import { newsFeed } from "./news-feed";
import { nines } from "./nines";
import { photoSharing } from "./photo-sharing";
import { urlShortener } from "./url-shortener";

/** Fermi Forge scenarios in a suggested order, easiest first. */
export const FORGE_SCENARIOS: readonly Scenario[] = [urlShortener, nines, chat, photoSharing, newsFeed, liveStream];
export const FORGE_BY_ID: Readonly<Record<string, Scenario>> = Object.fromEntries(FORGE_SCENARIOS.map((s) => [s.id, s]));
