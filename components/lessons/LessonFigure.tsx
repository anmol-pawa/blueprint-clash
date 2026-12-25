"use client";
import { useState, type PointerEvent } from "react";
import type { BarsFigure, CurveFigure, LessonFigure, MatrixFigure, RaceFigure } from "@/lib/lessons/system";

/** Series colours in fixed order, checked for colour-blind separation and contrast on the chart surface #071027. */
const SERIES = ["#2f9bd6", "#c98500", "#9b6ee0", "#199e70"];
const DASH = [undefined, undefined, undefined, "6 4"];

function Swatch({ i }: { i: number }) {
  return <span aria-hidden className="inline-block h-2.5 w-3.5 shrink-0" style={{ background: SERIES[i] }} />;
}

function Frame({ title, unit, caption, children }: { title: string; unit?: string; caption: string; children: React.ReactNode }) {
  return (
    <figure className="panel min-w-0 p-3">
      <h2 className="font-display text-lg text-[var(--accent-2)]">{title}</h2>
      {unit && <p className="text-xs text-white/60">{unit}</p>}
      <div className="mt-2">{children}</div>
      <figcaption className="mt-3 text-xs leading-relaxed text-white/70">{caption}</figcaption>
    </figure>
  );
}

const W = 360, H = 220, PAD = { l: 42, r: 12, t: 8, b: 38 };

function Curve({ figure: f }: { figure: CurveFigure }) {
  const [at, setAt] = useState<number | null>(null);
  const scale = (log: boolean, ticks: { at: number }[], from: number, to: number) => {
    const g = (v: number) => (log ? Math.log10(v) : v);
    const [lo, hi] = [g(ticks[0].at), g(ticks[ticks.length - 1].at)];
    return (v: number) => from + ((g(v) - lo) / (hi - lo)) * (to - from);
  };
  const x = scale(f.xLog, f.xTicks, PAD.l, W - PAD.r);
  const xs = f.series[0].points.map((p) => p[0]);
  const top = Math.max(f.yTicks[f.yTicks.length - 1].at, ...f.series.flatMap((s) => s.points.map((p) => p[1])));
  const y = scale(f.yLog, [f.yTicks[0], { at: top }], H - PAD.b, PAD.t);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    setAt(xs.reduce((best, v, i) => (Math.abs(x(v) - px) < Math.abs(x(xs[best]) - px) ? i : best), 0));
  };
  const shown = at === null ? null : f.readouts[at];
  return (
    <Frame title={f.title} caption={f.caption}>
      <ul className="mb-2 flex flex-col gap-1 text-xs sm:grid sm:grid-cols-2">
        {f.series.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2">
            <Swatch i={i} />
            <span>{s.label}</span>
            {shown && <strong className="ml-auto tabular-nums sm:ml-1">{shown.ys[i]}</strong>}
          </li>
        ))}
      </ul>
      <p className="mb-1 min-h-4 text-xs text-white/60">{shown ? `At ${shown.x} ${f.xLabel}` : `${f.yLabel}, up; ${f.xLabel}, across. Touch the chart to read values.`}</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full touch-pan-y" role="img" aria-label={`${f.title}. The table below lists the values.`} onPointerMove={move} onPointerDown={move} onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}>
        <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} fill="#071027" />
        {f.yTicks.map((t) => (
          <g key={t.at}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t.at)} y2={y(t.at)} stroke="#1c3266" />
            <text x={PAD.l - 5} y={y(t.at) + 4} textAnchor="end" fontSize={11} fill="#a9c4ee">{t.label}</text>
          </g>
        ))}
        {f.xTicks.map((t, i) => (
          <text key={t.at} x={x(t.at)} y={H - PAD.b + 17} textAnchor={i === f.xTicks.length - 1 ? "end" : "middle"} fontSize={11} fill="#a9c4ee">{t.label}</text>
        ))}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 3} textAnchor="middle" fontSize={11} fill="#a9c4ee">{f.xLabel}</text>
        {at !== null && <line x1={x(xs[at])} x2={x(xs[at])} y1={PAD.t} y2={H - PAD.b} stroke="#a9c4ee" strokeDasharray="2 3" />}
        {f.series.map((s, i) => (
          <path key={s.label} d={s.points.map((p, j) => `${j ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("")} fill="none" stroke={SERIES[i]} strokeWidth={2.5} strokeDasharray={DASH[i]} />
        ))}
        {at !== null && f.series.map((s, i) => <rect key={s.label} x={x(xs[at]) - 4} y={y(s.points[at][1]) - 4} width={8} height={8} fill={SERIES[i]} stroke="#071027" strokeWidth={2} />)}
      </svg>
      <table className="mt-2 w-full border-collapse text-left text-xs tabular-nums">
        <thead>
          <tr className="align-bottom text-white/70">
            <th className="py-1 pr-2 font-normal">{f.xLabel}</th>
            {f.series.map((s) => <th key={s.label} className="py-1 pr-2 font-normal">{s.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {f.tableRows.map((r) => (
            <tr key={r} className="border-t border-slate-600">
              <th className="whitespace-nowrap py-1 pr-2 font-normal">{f.readouts[r].x}</th>
              {f.readouts[r].ys.map((v, i) => <td key={i} className="whitespace-nowrap py-1 pr-2">{v}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Frame>
  );
}

function Bars({ figure: f }: { figure: BarsFigure }) {
  const most = Math.max(...f.rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
  return (
    <Frame title={f.title} unit={f.unit} caption={f.caption}>
      <ul className="mb-3 flex gap-4 text-xs">
        {f.parts.map((p, i) => <li key={p} className="flex items-center gap-2"><Swatch i={i} />{p}</li>)}
      </ul>
      <ul className="flex flex-col gap-3">
        {f.rows.map((r) => (
          <li key={r.label} className="text-sm">
            <div className="flex flex-wrap justify-between gap-x-3">
              <span>{r.label}</span>
              <span className="tabular-nums" aria-label={r.values.map((v, i) => `${f.parts[i]} ${Math.round(v)}`).join(", ")}>{r.text}</span>
            </div>
            <div aria-hidden className="mt-1 flex h-3.5 gap-0.5 bg-[#071027]">
              {r.values.map((v, i) => v > 0 && <span key={i} style={{ width: `${(100 * v) / most}%`, background: SERIES[i] }} />)}
            </div>
            {r.note && <p className="mt-1 text-xs text-[var(--accent-2)]">{r.note}</p>}
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const versionName = (v: number | null) => (v === null ? "empty" : v === 0 ? "old value" : `version ${v}`);

function Store({ name, value, tone }: { name: string; value: string; tone: string }) {
  return (
    <div className={`flex-1 rounded border-2 bg-[#071027] p-2 text-center ${tone}`}>
      <div className="text-xs text-white/60">{name}</div>
      <div className="font-display text-base">{value}</div>
    </div>
  );
}

function Race({ figure: f }: { figure: RaceFigure }) {
  const [run, setRun] = useState(0);
  const [step, setStep] = useState(0);
  const { events, startCache, verdict } = f.runs[run];
  const now = step === 0 ? { db: 0, cache: startCache } : events[step - 1];
  const actors = [...new Set(events.map((e) => e.actor))];
  const over = step === events.length;
  const stale = now.cache !== null && now.cache < now.db;
  return (
    <Frame title={f.title} caption={f.caption}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a run">
        {f.runs.map((r, i) => (
          <button key={r.label} aria-pressed={i === run} onClick={() => { setRun(i); setStep(0); }} className={`px-btn min-h-11 px-3 text-sm ${i === run ? "px-btn-primary" : ""}`}>{r.label}</button>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Store name="Database" value={versionName(now.db)} tone="border-slate-500" />
        <Store name="Cache" value={versionName(now.cache) + (stale ? " (stale)" : "")} tone={stale ? "border-red-400 text-red-200" : "border-slate-500"} />
      </div>
      <ol className="mt-3 flex flex-col gap-1.5">
        {events.map((e, i) => {
          const lane = actors.indexOf(e.actor);
          return (
            <li key={i} className={`w-[86%] rounded-r border-l-4 bg-white/5 px-2 py-1.5 text-sm ${lane ? "self-end" : ""} ${i < step ? "" : "opacity-25"} ${i === step - 1 ? "bg-white/15" : ""}`} style={{ borderColor: SERIES[lane] }} aria-hidden={i >= step}>
              <strong>{e.actor}</strong> {i < step ? e.text : "…"}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 min-h-16 text-sm leading-relaxed" aria-live="polite" data-testid="race-verdict">
        {over ? verdict : step === 0 ? "Press Next step. What could go wrong here?" : ""}
      </p>
      <div className="flex gap-2">
        <button onClick={() => setStep(step - 1)} disabled={step === 0} className="px-btn min-h-11 flex-1 px-3 text-sm">Back</button>
        <button onClick={() => setStep(over ? 0 : step + 1)} className="px-btn px-btn-primary min-h-11 flex-[2] px-3 text-sm">{over ? "Start again" : "Next step"}</button>
      </div>
    </Frame>
  );
}

function Matrix({ figure: f }: { figure: MatrixFigure }) {
  return (
    <Frame title={f.title} caption={f.caption}>
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="align-bottom text-xs text-white/70">
            <th className="py-1 pr-2 font-normal">{f.rowHeader}</th>
            {f.columns.map((c) => <th key={c} className="py-1 pr-2 font-normal">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {f.rows.map((r) => (
            <tr key={r.label} className="border-t border-slate-600 align-top">
              <th className="py-2 pr-2 font-normal">{r.label}</th>
              {r.cells.map((c, i) => <td key={i} className={`py-2 pr-2 ${c.ok ? "text-emerald-300" : "text-red-300"}`}>{c.ok ? "✓" : "✗"} {c.text}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Frame>
  );
}

export function LessonFigureView({ figure }: { figure: LessonFigure }) {
  switch (figure.kind) {
    case "curve":
      return <Curve figure={figure} />;
    case "bars":
      return <Bars figure={figure} />;
    case "race":
      return <Race figure={figure} />;
    case "matrix":
      return <Matrix figure={figure} />;
  }
}
