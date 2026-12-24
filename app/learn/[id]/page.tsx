import { notFound } from "next/navigation";
import { deckForTopic } from "@/content/decks";
import { ALL_LESSONS, lessonById } from "@/content/lessons/registry";
import { ALL_SYSTEM_LESSONS, systemLessonById } from "@/content/system-lessons/registry";
import { LessonClient } from "./LessonClient";
import { SystemLessonClient } from "./SystemLessonClient";

export const dynamicParams = false;

export function generateStaticParams() {
  return [...ALL_LESSONS, ...ALL_SYSTEM_LESSONS].map((l) => ({ id: l.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `${(lessonById(id) ?? systemLessonById(id))?.title ?? "Lesson"}: Blueprint Clash` };
}

export default async function LessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lesson = lessonById(id);
  if (lesson) return <LessonClient lesson={lesson} deckId={deckForTopic(lesson.cardTopic).id} nextId={ALL_LESSONS[ALL_LESSONS.indexOf(lesson) + 1]?.id ?? null} />;
  // The figures are solved here, at build time: the browser gets only their points.
  const system = systemLessonById(id);
  if (!system) notFound();
  return <SystemLessonClient lesson={system} deckId={deckForTopic(system.cardTopic).id} nextId={ALL_SYSTEM_LESSONS[ALL_SYSTEM_LESSONS.indexOf(system) + 1]?.id ?? null} />;
}
