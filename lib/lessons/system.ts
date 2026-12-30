/** A line chart with labelled ticks. Values come from a solver; `log` axes need positive data. */
export interface CurveFigure {
  kind: "curve";
  title: string;
  xLabel: string;
  yLabel: string;
  xLog: boolean;
  yLog: boolean;
  xTicks: { at: number; label: string }[];
  yTicks: { at: number; label: string }[];
  /** At most four. All series share the same x values. */
  series: { label: string; points: [number, number][] }[];
  /** Printed values, one row per point: the x value, then one entry per series. */
  readouts: { x: string; ys: string[] }[];
  /** Which readouts the table under the chart lists. */
  tableRows: number[];
  caption: string;
}

/** Prints a curve's points, and picks the table rows nearest to `xs`. */
export function printCurve(series: CurveFigure["series"], xs: number[], x: (v: number) => string, y: (v: number) => string): Pick<CurveFigure, "readouts" | "tableRows"> {
  const grid = series[0].points.map((p) => p[0]);
  return {
    readouts: grid.map((v, i) => ({ x: x(v), ys: series.map((s) => y(s.points[i][1])) })),
    tableRows: xs.map((v) => grid.reduce((best, g, i) => (Math.abs(g - v) < Math.abs(grid[best] - v) ? i : best), 0)),
  };
}

/** Horizontal stacked bars, for comparing a few choices on one unit. */
export interface BarsFigure {
  kind: "bars";
  title: string;
  unit: string;
  parts: string[];
  rows: { label: string; values: number[]; text: string; note?: string }[];
  caption: string;
}

/** What one store holds at some point of a run. `bad` marks a value that is wrong. */
export interface StoreState {
  name: string;
  value: string;
  bad?: boolean;
}

/** A run of concurrent steps that the player walks through one at a time. */
export interface RaceFigure {
  kind: "race";
  title: string;
  runs: { label: string; start: StoreState[]; events: { actor: string; text: string; stores: StoreState[] }[]; verdict: string }[];
  caption: string;
}

/** What each choice can and cannot rule out. */
export interface MatrixFigure {
  kind: "matrix";
  title: string;
  /** What the rows are, above the first column. */
  rowHeader: string;
  columns: string[];
  rows: { label: string; cells: { ok: boolean; text: string }[] }[];
  caption: string;
}

export type LessonFigure = CurveFigure | BarsFigure | RaceFigure | MatrixFigure;

export interface DesignOption {
  name: string;
  how: string;
  gain: string;
  cost: string;
  /** The requirement that makes this the right pick. */
  pickWhen: string;
}

/**
 * A system design lesson: a requirement, a prediction, the options with their costs, what decides between them,
 * figures from a solver, and what breaks at 10x. Markdown fields support what `Prose` supports.
 */
export interface SystemLesson {
  id: string;
  /** Curriculum level, "H1" to "H13". */
  level: string;
  title: string;
  oneLiner: string;
  /** The situation, with its numbers and assumptions. */
  requirement: string;
  /** Asked before anything is explained. The first option is right; the page shuffles them. */
  predict: { question: string; options: string[]; explain: string };
  options: DesignOption[];
  decidingFactor: string;
  figures: LessonFigure[];
  atTenX: string;
  interviewSignal: string;
  mistakes: string;
  furtherReading?: string;
  /** Card topics to drill afterwards, e.g. "H4.stampede". */
  cardTopic: string;
}

export function validateSystemLessons(lessons: readonly SystemLesson[]): string[] {
  const errs: string[] = [];
  const seen = new Set<string>();
  for (const l of lessons) {
    const err = (m: string) => errs.push(`${l.id}: ${m}`);
    if (seen.has(l.id)) err("duplicate id");
    seen.add(l.id);
    if (!/^H([1-9]|1[0-3])$/.test(l.level)) err("level must be H1 to H13");
    if (!l.cardTopic.startsWith(`${l.level}.`)) err("card topic belongs to another level");
    for (const k of ["title", "oneLiner", "requirement", "decidingFactor", "atTenX", "interviewSignal", "mistakes"] as const) {
      if (l[k].trim() === "") err(`empty ${k}`);
    }
    if (!/\d/.test(l.requirement)) err("a requirement needs numbers");
    if (l.options.length < 3) err("fewer than three options is an answer, not a trade-off");
    for (const o of l.options) if (Object.values(o).some((v) => v.trim() === "")) err(`option ${o.name} has an empty field`);
    if (l.predict.options.length < 3 || new Set(l.predict.options).size !== l.predict.options.length) err("a prediction needs three or more distinct options");
    if (l.predict.explain.includes("**")) err("the prediction is shown as plain text, without Markdown");
    if (l.figures.length === 0) err("no figure");
    for (const f of l.figures) {
      if (f.caption.trim() === "") err(`${f.title}: no caption`);
      if (f.kind === "curve") {
        if (f.series.length > 4) err(`${f.title}: more than four series`);
        const xs = f.series.flatMap((s) => s.points.map((p) => p[0])), ys = f.series.flatMap((s) => s.points.map((p) => p[1]));
        if (f.series.some((s) => s.points.length !== f.readouts.length || s.points.some((p, i) => p[0] !== f.series[0].points[i][0]))) err(`${f.title}: series do not share their x values`);
        if (![...xs, ...ys].every(Number.isFinite) || (f.xLog && Math.min(...xs) <= 0) || (f.yLog && Math.min(...ys) <= 0)) err(`${f.title}: values do not fit the axes`);
        if (Math.min(...xs) < f.xTicks[0].at) err(`${f.title}: a line starts left of the first tick, outside the chart`);
        if (Math.max(...xs) > f.xTicks[f.xTicks.length - 1].at) err(`${f.title}: a line ends right of the last tick, outside the chart`);
        if (Math.min(...ys) < f.yTicks[0].at) err(`${f.title}: a line falls below the lowest tick, outside the chart`);
      }
      if (f.kind === "bars" && f.rows.some((r) => r.values.length !== f.parts.length)) err(`${f.title}: bars and parts differ`);
      if (f.kind === "matrix" && f.rows.some((r) => r.cells.length !== f.columns.length)) err(`${f.title}: cells and columns differ`);
      if (f.kind === "race" && f.runs.some((r) => r.events.length === 0)) err(`${f.title}: an empty run`);
      if (f.kind === "race" && f.runs.some((r) => r.events.some((e) => e.stores.length !== r.start.length))) err(`${f.title}: stores come and go during a run`);
    }
  }
  return errs;
}

/** How far to rotate the prediction's options, so that the right one is not always first. Stable per lesson. */
export function rotationFor(id: string, options: number): number {
  let h = 0x811c9dc5; // FNV-1a
  for (const c of `predict:${id}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return ((h ^ (h >>> 16)) >>> 0) % options;
}
