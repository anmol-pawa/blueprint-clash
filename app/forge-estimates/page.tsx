import Link from "next/link";
import { ForgeIndex } from "@/components/forge/ForgeIndex";
import { FORGE_SCENARIOS } from "@/content/forge/registry";

export const metadata = { title: "Fermi Forge: Blueprint Clash" };

export default function ForgePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-3 p-3">
      <header className="flex items-center justify-between gap-2">
        <div>
          <p className="font-display text-xs tracking-[0.3em] text-[var(--accent-2)]">H1 · ESTIMATION</p>
          <h1 className="font-display text-2xl text-[var(--accent)]">Fermi Forge</h1>
        </div>
        <Link href="/" className="px-btn flex min-h-11 items-center px-3 text-sm">Home</Link>
      </header>
      <p className="text-sm text-white/70">
        Five minutes of arithmetic decide the shape of a design. Work out traffic, storage, bandwidth and fleet size step by step, and say what each number means. Three stars take a clean first try on every estimate.
      </p>
      <ForgeIndex scenarios={FORGE_SCENARIOS.map((s) => ({ id: s.id, title: s.title, blurb: s.blurb, steps: s.steps.length }))} />
    </main>
  );
}
