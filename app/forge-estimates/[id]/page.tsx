import Link from "next/link";
import { notFound } from "next/navigation";
import { FermiForge } from "@/components/forge/FermiForge";
import { FORGE_BY_ID, FORGE_SCENARIOS } from "@/content/forge/registry";

export const dynamicParams = false;

export function generateStaticParams() {
  return FORGE_SCENARIOS.map((s) => ({ id: s.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `${FORGE_BY_ID[id]?.title ?? "Scenario"}: Fermi Forge: Blueprint Clash` };
}

export default async function ForgeScenarioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scenario = FORGE_BY_ID[id];
  if (!scenario) notFound();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-3 p-3">
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl text-[var(--accent)]">{scenario.title}</h1>
        <Link href="/forge-estimates" className="px-btn flex min-h-11 shrink-0 items-center px-3 text-sm">All scenarios</Link>
      </header>
      <FermiForge scenarioId={scenario.id} />
    </main>
  );
}
