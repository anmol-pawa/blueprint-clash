import Link from "next/link";
import { REVIEW_BANKS } from "@/content/mock/registry";
import { WORKSHOP_REGISTRY } from "@/content/workshop/registry";
import { MOCK_CONFIG } from "@/lib/mock/config";
import { eligibleMocks } from "@/lib/mock/session";
import { loadPackageWith } from "@/lib/workshop/load";
import { activePhases } from "@/lib/workshop/validate";

export const metadata = { title: "Machine-coding mocks: Blueprint Clash" };

export default async function MockIndex() {
  const workshops = await Promise.all(
    Object.entries(WORKSHOP_REGISTRY).map(async ([id, mods]) => ({ id, title: mods.meta.title, phases: activePhases(await loadPackageWith(id, mods)) })),
  );
  const mocks = eligibleMocks(workshops, Object.keys(REVIEW_BANKS));
  const b = MOCK_CONFIG.budgets;
  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl space-y-3 p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="font-display text-xs tracking-[0.3em] text-[var(--accent-2)]">INTERVIEW MODE</p>
          <h1 className="font-display text-3xl text-[var(--accent)]">Machine-coding mocks</h1>
        </div>
        <Link href="/" className="px-btn flex min-h-11 items-center px-3 text-sm">
          Menu
        </Link>
      </header>
      <section className="panel space-y-2 p-4 text-sm">
        <p>
          A {MOCK_CONFIG.totalMinutes}-minute round the way big-tech machine-coding interviews run it: clarify {b.clarify}, design {b.design}, code {b.code}, two Change Storms of {b.storm1}, then {b.review} minutes of questions about
          the code you wrote. No hints, no reference, and the hidden tests report counts only.
        </p>
        <p className="text-white/70">The scorecard grades design, extensibility, code quality, testing and communication, and says which level (SDE II, Senior, Staff) the run showed.</p>
      </section>
      <ul className="grid gap-2 sm:grid-cols-2" aria-label="Mock problems">
        {mocks.map((m) => (
          <li key={m.id}>
            <Link href={`/mock/${m.id}`} className="px-btn flex min-h-14 w-full flex-col items-start gap-1 p-3 text-left">
              <span className="text-sm text-[var(--accent-2)]">{m.title}</span>
              <span className="text-xs text-white/70">{m.hasBank ? "Problem-specific review questions" : "General review questions"}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
