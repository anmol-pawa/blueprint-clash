import { notFound } from "next/navigation";
import { REFACTOR_REGISTRY } from "@/content/refactor/registry";
import { DRIVER } from "@/lib/judge/native";
import { toRefactorBundle } from "@/lib/refactor/bundle";
import { loadRefactor } from "@/lib/refactor/load";
import { RefactorClient } from "./RefactorClient";

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(REFACTOR_REGISTRY).map((id) => ({ id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `${REFACTOR_REGISTRY[id]?.title ?? "Refactor Arena"}: Blueprint Clash` };
}

export default async function RefactorModulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const meta = REFACTOR_REGISTRY[id];
  if (!meta) notFound();
  const pkg = await loadRefactor(id, undefined, meta);
  return <RefactorClient bundle={toRefactorBundle(pkg, DRIVER)} />;
}
