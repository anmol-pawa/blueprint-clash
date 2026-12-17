import { notFound } from "next/navigation";
import { REVIEW_BANKS, genericQuestions } from "@/content/mock/registry";
import { WORKSHOP_REGISTRY } from "@/content/workshop/registry";
import { DRIVER } from "@/lib/judge/native";
import { mockPhases } from "@/lib/mock/config";
import { toBundle } from "@/lib/workshop/bundle";
import { loadPackageWith } from "@/lib/workshop/load";
import { activePhases } from "@/lib/workshop/validate";
import { MockClient } from "./MockClient";

export const dynamicParams = false;

export async function generateStaticParams() {
  const ids: { id: string }[] = [];
  for (const [id, mods] of Object.entries(WORKSHOP_REGISTRY)) {
    if (mockPhases(activePhases(await loadPackageWith(id, mods)))) ids.push({ id });
  }
  return ids;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `Mock: ${WORKSHOP_REGISTRY[id]?.meta.title ?? "Machine coding"}: Blueprint Clash` };
}

export default async function MockPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const mods = WORKSHOP_REGISTRY[id];
  if (!mods) notFound();
  const bundle = toBundle(await loadPackageWith(id, mods), DRIVER);
  const phases = mockPhases(bundle.phases);
  if (!phases) notFound();
  return <MockClient bundle={{ ...bundle, phases }} bank={REVIEW_BANKS[id]?.questions ?? []} generic={genericQuestions} />;
}
