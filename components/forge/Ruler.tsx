import { rulerPosition } from "@/lib/forge/engine";

const TICKS = [
  { ratio: 0.01, label: "÷100" },
  { ratio: 0.1, label: "÷10" },
  { ratio: 1, label: "answer" },
  { ratio: 10, label: "×10" },
  { ratio: 100, label: "×100" },
];

/** Log ruler: how far each guess fell from the answer, in orders of magnitude. `band` is the accepted range as ratios. */
export function Ruler({ ratios, band }: { ratios: readonly number[]; band: readonly [number, number] }) {
  const pc = (r: number) => `${rulerPosition(r) * 100}%`;
  const describe = ratios.map((r) => `${Number(r.toPrecision(2))} times the answer`).join(", then ");
  return (
    <div className="px-5 pb-5 pt-4" role="img" aria-label={`Your guess was ${describe}`} data-testid="ruler">
      <div className="relative h-4 border-2 border-[#060d20] bg-[#122650]">
        <div className="absolute inset-y-0 bg-emerald-500/70" style={{ left: pc(band[0]), width: `${(rulerPosition(band[1]) - rulerPosition(band[0])) * 100}%` }} />
        {TICKS.map((t) => (
          <div key={t.label} className="absolute top-0 h-4" style={{ left: pc(t.ratio) }}>
            <div className="h-full w-0.5 -translate-x-1/2 bg-white/40" />
            <span className="absolute left-0 top-5 -translate-x-1/2 whitespace-nowrap text-[11px] text-white/70">{t.label}</span>
          </div>
        ))}
        {ratios.map((r, i) => (
          <div key={i} className={`absolute -top-3 -translate-x-1/2 font-display text-sm leading-none ${i === ratios.length - 1 ? "text-[var(--accent-2)]" : "text-white/50"}`} style={{ left: pc(r) }}>
            ▼
          </div>
        ))}
      </div>
    </div>
  );
}
