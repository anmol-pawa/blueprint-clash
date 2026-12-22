/** Fermi Forge (GDD §5.7): guided back-of-envelope chains whose every number comes from `lib/estimation`. */

/** What an answer measures. It decides how typed text is read and how numbers are shown. */
export type Quantity = "perSecond" | "bytes" | "bitsPerSecond" | "count" | "duration";

/** `magnitude` accepts within a factor of 2 either way, `computed` within 25 %. */
export type Precision = "magnitude" | "computed";

/** Givens and solved steps by key. Bytes, bits per second, seconds and plain counts. */
export type Values = Readonly<Record<string, number>>;

export interface Given {
  key: string;
  label: string;
  /** Possible values; a variant picks one per given, so a replay has new numbers. */
  options: readonly number[];
  show: (v: number) => string;
}

/** A known wrong turn. When a missed answer lands on it, the forge names the mistake instead of just saying "no". */
export interface Trap {
  solve: (v: Values) => number;
  diagnosis: string;
}

export interface Step {
  /** Key under which the solved value is available to later steps. */
  key: string;
  title: string;
  prompt: string;
  quantity: Quantity;
  precision: Precision;
  solve: (v: Values) => number;
  /** The method in words, shown after the first miss. */
  hint: string;
  /** The arithmetic with this variant's numbers, shown once the step is over. */
  working: (v: Values) => string;
  /** What the number means for the design. */
  soWhat: (v: Values) => string;
  traps: readonly Trap[];
}

export interface Scenario {
  id: string;
  title: string;
  blurb: string;
  brief: string;
  givens: readonly Given[];
  steps: readonly Step[];
  /** How to say the result aloud in an interview. */
  say: (v: Values) => string;
  /** What breaks first at ten times the load. */
  atTenX: string;
}
