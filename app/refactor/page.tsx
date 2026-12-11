import { REFACTOR_REGISTRY } from "@/content/refactor/registry";
import { RefactorIndex } from "./RefactorIndex";

export const metadata = { title: "Refactor Arena: Blueprint Clash" };

export default function RefactorPage() {
  const modules = Object.values(REFACTOR_REGISTRY).map((m) => ({ id: m.id, title: m.title, goal: m.goal, concepts: m.concepts }));
  return <RefactorIndex modules={modules} />;
}
