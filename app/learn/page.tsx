import { ALL_LESSONS } from "@/content/lessons/registry";
import { ALL_SYSTEM_LESSONS } from "@/content/system-lessons/registry";
import { LearnIndex } from "./LearnIndex";

export const metadata = { title: "Lessons: Blueprint Clash" };

const row = ({ id, level, title, oneLiner }: { id: string; level: string; title: string; oneLiner: string }) => ({ id, level, title, oneLiner });

export default function LearnPage() {
  return (
    <LearnIndex
      sections={[
        { id: "system-design", title: "System design", blurb: "Each lesson: a requirement with numbers, your prediction, the options and their costs, figures from a simulator, and what breaks at 10x.", lessons: ALL_SYSTEM_LESSONS.map(row) },
        { id: "low-level-design", title: "Low-level design", blurb: "Each lesson: the smell, a C++ before and after, how to say it in an interview, and what over-applying it costs.", lessons: ALL_LESSONS.map(row) },
      ]}
    />
  );
}
