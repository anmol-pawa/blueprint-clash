import { WORKSHOP_REGISTRY } from "@/content/workshop/registry";
import { ReviewClient } from "./ReviewClient";

export const metadata = { title: "Daily Review: Blueprint Clash" };

export default function ReviewPage() {
  return <ReviewClient workshopTitles={Object.fromEntries(Object.entries(WORKSHOP_REGISTRY).map(([id, m]) => [id, m.meta.title]))} />;
}
