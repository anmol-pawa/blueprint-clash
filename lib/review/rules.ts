// Senior Review v1 rules (GDD §5.3 step 5). Each rule reads the merged declaration model and returns findings.
import type { ClassInfo, Finding, FileModel, MethodInfo } from "./model";

export const GOD_CLASS_METHODS = 12;
export const GOD_CLASS_LINES = 300;

export interface ReviewModel {
  files: FileModel[];
  classes: ClassInfo[];
  byName: Map<string, ClassInfo>;
}

export function buildModel(files: FileModel[]): ReviewModel {
  const classes = files.flatMap((f) => f.classes);
  const byName = new Map<string, ClassInfo>();
  for (const c of classes) byName.set(c.name, c);
  return { files, classes, byName };
}

/** Known ancestors of `c`, nearest first. Unknown bases (e.g. from the standard library) are skipped; cycles are guarded. */
function ancestors(m: ReviewModel, c: ClassInfo): ClassInfo[] {
  const out: ClassInfo[] = [];
  const seen = new Set<string>([c.name]);
  const queue = [...c.bases];
  while (queue.length) {
    const name = queue.shift() as string;
    if (seen.has(name)) continue;
    seen.add(name);
    const b = m.byName.get(name);
    if (!b) continue;
    out.push(b);
    queue.push(...b.bases);
  }
  return out;
}

/** Introduces polymorphism: a virtual function that is not an override. Pure overriders are judged through their (known) base, so a base declared in an unreviewed file such as the provided api.h cannot cause a false positive. */
const declaresVirtualBehaviour = (c: ClassInfo) => c.methods.some((x) => x.isVirtual && !x.isOverride && !x.isDtor && !x.isCtor);
const dtorOf = (c: ClassInfo): MethodInfo | undefined => c.methods.find((x) => x.isDtor);

/** Virtual destructor, a protected non-virtual one (C.35), or a deleted/inherited-virtual one all make base-pointer deletion safe. */
function destructionIsSafe(m: ReviewModel, c: ClassInfo): boolean {
  for (const k of [c, ...ancestors(m, c)]) {
    const d = dtorOf(k);
    if (d && d.isVirtual) return true;
    if (d && d.access !== "public" && k === c) return true;
  }
  return false;
}

export type Rule = (m: ReviewModel) => Finding[];

export const virtualDestructor: Rule = (m) => {
  const out: Finding[] = [];
  for (const c of m.classes) {
    if (!declaresVirtualBehaviour(c)) continue;
    if (c.isFinal && c.bases.length === 0) continue;
    if (destructionIsSafe(m, c)) continue;
    out.push({
      rule: "virtual-destructor",
      severity: "blocker",
      file: c.file,
      line: c.line,
      subject: c.name,
      message: `${c.name} has virtual functions but no virtual destructor. Deleting a derived object through a ${c.name}* is undefined behaviour.`,
      fix: `Add \`virtual ~${c.name}() = default;\`, or make the destructor protected and non-virtual if nobody should delete through the base.`,
      lesson: "CUR L1 · Virtual destructors",
    });
  }
  return out;
};

export const rawNew: Rule = (m) =>
  m.files.flatMap((f) =>
    f.news
      .filter((n) => !n.owned)
      .map((n) => ({
        rule: "raw-new",
        severity: "blocker" as const,
        file: n.file,
        line: n.line,
        message: "A raw `new` with no owner: nothing in this statement guarantees the object is ever deleted.",
        fix: "Use `std::make_unique<T>(...)` (or `make_shared` when ownership is really shared) and pass `T*`/`T&` for non-owning use.",
        lesson: "CUR L1 · RAII and ownership",
      })),
  );

/** A type with behaviour and public mutable data lets any caller break its invariants. Plain data carriers (no member functions) are exempt. */
export const publicMutableFields: Rule = (m) => {
  const out: Finding[] = [];
  for (const c of m.classes) {
    const hasBehaviour = c.methods.some((x) => !x.isCtor && !x.isDtor) || c.bases.length > 0;
    if (!hasBehaviour) continue;
    for (const f of c.fields) {
      if (f.access !== "public" || f.isStatic || f.isImmutable) continue;
      out.push({
        rule: "public-mutable-field",
        severity: "blocker",
        file: c.file,
        line: f.line,
        subject: c.name,
        message: `${c.name}::${f.name} is public and mutable on a type that has behaviour, so any caller can break its invariants.`,
        fix: "Make the field private and expose the operations (or a const getter) that keep the invariant true.",
        lesson: "CUR L1 · Invariants and encapsulation",
      });
    }
  }
  return out;
};

const sameSignature = (a: MethodInfo, b: MethodInfo) => a.name === b.name && a.isConst === b.isConst && a.paramCount === b.paramCount;

export const missingOverride: Rule = (m) => {
  const out: Finding[] = [];
  for (const c of m.classes) {
    const above = ancestors(m, c);
    if (!above.length) continue;
    for (const meth of c.methods) {
      if (meth.isCtor || meth.isDtor || meth.isStatic || meth.isOperator || meth.isOverride || meth.isFinal || meth.isDeleted) continue;
      const overridden = above.some((a) => a.methods.some((x) => x.isVirtual && !x.isDtor && sameSignature(x, meth)));
      if (!overridden) continue;
      out.push({
        rule: "missing-override",
        severity: "minor",
        file: c.file,
        line: meth.line,
        subject: c.name,
        message: `${c.name}::${meth.name} overrides a virtual function but is not marked \`override\`. A signature typo later would silently create a new function instead.`,
        fix: "Add `override` after the parameter list (and drop the redundant `virtual`).",
        lesson: "CUR L1 · Overriding and `override`",
      });
    }
  }
  return out;
};

/** Counts member functions that carry the design (not constructors, the destructor or defaulted/deleted specials) plus every line of the class and of its out-of-class definitions. */
export const godClass: Rule = (m) => {
  const out: Finding[] = [];
  const defs = m.files.flatMap((f) => f.functions);
  for (const c of m.classes) {
    const methods = c.methods.filter((x) => !x.isCtor && !x.isDtor && !x.isDefaulted && !x.isDeleted).length;
    const outside = defs.filter((d) => d.owner === c.name).reduce((s, d) => s + (d.endLine - d.line + 1), 0);
    const lines = c.endLine - c.line + 1 + outside;
    if (methods <= GOD_CLASS_METHODS && lines <= GOD_CLASS_LINES) continue;
    out.push({
      rule: "god-class",
      severity: "major",
      file: c.file,
      line: c.line,
      subject: c.name,
      message: `${c.name} has ${methods} methods and about ${lines} lines (limits ${GOD_CLASS_METHODS} and ${GOD_CLASS_LINES}). It probably has more than one reason to change.`,
      fix: "Name the responsibilities it mixes and move each behind its own small class or interface (SRP).",
      lesson: "CUR L2 · Single Responsibility",
    });
  }
  return out;
};

const isPolymorphic = (m: ReviewModel, c: ClassInfo) => [c, ...ancestors(m, c)].some((k) => k.methods.some((x) => x.isVirtual && !x.isCtor));

/** Passing a polymorphic type by value copies only the base subobject: the derived part and its overrides are sliced away. */
export const objectSlicing: Rule = (m) => {
  const out: Finding[] = [];
  const check = (file: string, line: number, where: string, params: { type: string; byValue: boolean }[]) => {
    for (const p of params) {
      const c = p.type ? m.byName.get(p.type) : undefined;
      if (!c || !p.byValue || !isPolymorphic(m, c)) continue;
      out.push({
        rule: "object-slicing",
        severity: "blocker",
        file,
        line,
        subject: c.name,
        message: `${where} takes a ${c.name} by value. ${c.name} is polymorphic, so a derived object passed here is sliced down to its base part.`,
        fix: `Take \`const ${c.name}&\` (or \`${c.name}&\`) for use, or a \`std::unique_ptr<${c.name}>\` to take ownership.`,
        lesson: "CUR L1 · Object slicing",
      });
    }
  };
  for (const c of m.classes) for (const meth of c.methods) if (!meth.isCtor || meth.params.length) check(c.file, meth.line, `${c.name}::${meth.name}`, meth.params);
  for (const f of m.files) for (const fn of f.functions) check(f.file, fn.line, fn.owner ? `${fn.owner}::${fn.name}` : fn.name, fn.params);
  return out;
};

export const DEEP_INHERITANCE_DEPTH = 3;

/** Longest chain of known bases above `c`; unknown (library) bases count as the root. */
function depthOf(m: ReviewModel, c: ClassInfo, seen = new Set<string>()): number {
  if (seen.has(c.name)) return 0;
  seen.add(c.name);
  let best = 0;
  for (const b of c.bases) {
    const base = m.byName.get(b);
    if (base) best = Math.max(best, 1 + depthOf(m, base, new Set(seen)));
  }
  return best;
}

export const deepInheritance: Rule = (m) =>
  m.classes
    .filter((c) => depthOf(m, c) > DEEP_INHERITANCE_DEPTH)
    .map((c) => ({
      rule: "deep-inheritance",
      severity: "major" as const,
      file: c.file,
      line: c.line,
      subject: c.name,
      message: `${c.name} sits ${depthOf(m, c)} levels below its root (limit ${DEEP_INHERITANCE_DEPTH}). Each level couples it to every ancestor's details.`,
      fix: "Prefer composition: hold the varying part behind an interface (Strategy/Decorator) instead of adding another subclass level.",
      lesson: "CUR L2 · Composition over inheritance",
    }));

export const LONG_FUNCTION_LINES = 40;

export const longFunction: Rule = (m) =>
  m.files.flatMap((f) =>
    f.bodies
      .filter((b) => b.bodyLines > LONG_FUNCTION_LINES)
      .map((b) => ({
        rule: "long-function",
        severity: "major" as const,
        file: f.file,
        line: b.line,
        subject: b.owner,
        message: `${b.owner ? `${b.owner}::` : ""}${b.name} is ${b.bodyLines} lines long (limit ${LONG_FUNCTION_LINES}). A reader cannot hold it in their head, and neither can a test.`,
        fix: "Extract the steps into small named functions (or collaborators) so the body reads as an outline.",
        lesson: "CUR L2 · Small functions",
      })),
  );

const TAG_WORDS = /type|kind|tag|category|variant/i;

/** A `switch` over a type tag with several arms is the shape polymorphism replaces: adding a type means editing this switch (and every sibling). */
export const typeTagSwitch: Rule = (m) =>
  m.files.flatMap((f) =>
    f.bodies.flatMap((b) =>
      b.switches
        .filter((s) => s.cases.length >= 3 && (TAG_WORDS.test(s.expr) || s.cases.some((c) => TAG_WORDS.test(c))))
        .map((s) => ({
          rule: "type-tag-switch",
          severity: "major" as const,
          file: f.file,
          line: s.line,
          subject: b.owner,
          message: `${b.owner ? `${b.owner}::` : ""}${b.name} switches on a type tag (\`${s.expr}\`, ${s.cases.length} cases). Every new type must edit this function: it is closed to extension.`,
          fix: "Give the varying behaviour a virtual function (or a Strategy) and let each type implement it.",
          lesson: "CUR L2 · Open/Closed",
        })),
    ),
  );

/** One `dynamic_cast` can be a legitimate probe; two or more in a function is a hand-written type switch. */
export const dynamicCastChain: Rule = (m) =>
  m.files.flatMap((f) =>
    f.bodies
      .filter((b) => b.dynamicCasts.length >= 2)
      .map((b) => ({
        rule: "dynamic-cast-chain",
        severity: "major" as const,
        file: f.file,
        line: b.dynamicCasts[0],
        subject: b.owner,
        message: `${b.owner ? `${b.owner}::` : ""}${b.name} uses dynamic_cast ${b.dynamicCasts.length} times: it asks each object what it is instead of letting the object do the work.`,
        fix: "Move the behaviour into a virtual function on the base (or use double dispatch/Visitor if operations must stay outside the types).",
        lesson: "CUR L2 · Liskov and polymorphism",
      })),
  );

const GETTER_NAME = /^(get|is|has|can|should|total|count|size|empty|length|name|id|balance|capacity)([A-Z_]|$)/;

/** A zero-argument, value-returning, getter-named member that is not `const` cannot be called through a const reference, and hints that it changes state. */
export const nonConstGetter: Rule = (m) => {
  const out: Finding[] = [];
  for (const c of m.classes) {
    for (const meth of c.methods) {
      if (meth.isConst || meth.isStatic || meth.isCtor || meth.isDtor || meth.isOperator || meth.isOverride || meth.isDeleted) continue;
      if (meth.paramCount !== 0 || meth.returnsVoid || meth.returnsMutableIndirect || !GETTER_NAME.test(meth.name)) continue;
      const bodies = m.files.flatMap((f) => f.bodies).filter((b) => b.owner === c.name && b.name === meth.name);
      if (bodies.some((b) => b.mutates)) continue;
      out.push({
        rule: "non-const-getter",
        severity: "minor",
        file: c.file,
        line: meth.line,
        subject: c.name,
        message: `${c.name}::${meth.name}() looks like a getter but is not \`const\`, so it cannot be called through a const reference and hints that it changes state.`,
        fix: "Add `const` after the parameter list (and to the same function in any base class).",
        lesson: "CUR L1 · const-correctness",
      });
    }
  }
  return out;
};

/** An unexplained literal hides a business rule; a named constant documents it and gives one place to change it. */
export const magicNumbers: Rule = (m) =>
  m.files.flatMap((f) =>
    f.bodies
      .filter((b) => b.magicNumbers.length > 0)
      .map((b) => ({
        rule: "magic-number",
        severity: "minor" as const,
        file: f.file,
        line: b.magicNumbers[0].line,
        subject: b.owner,
        message: `${b.owner ? `${b.owner}::` : ""}${b.name} uses unnamed constants (${b.magicNumbers.map((n) => n.text).join(", ")}). A reader cannot tell what they mean or where else they must change.`,
        fix: "Give each a name: `static constexpr int kMaxLoans = 5;` (or a config value injected through the constructor).",
        lesson: "CUR L2 · Named constants",
      })),
  );

const VAGUE_MEMBER = new Set(["tmp", "temp", "foo", "bar", "baz", "stuff", "thing", "things", "doit", "dostuff", "dothing", "func", "obj", "val", "var"]);
const VAGUE_CLASS = new Set(["helper", "helpers", "util", "utils", "misc", "stuff", "thing", "manager", "handler", "data", "info"]);
const bare = (n: string) => n.replace(/^m_/, "").replace(/_+$/, "").replace(/^_+/, "");

/** A short, heuristic list of placeholder names; it cannot judge good names, only flag the usual non-names. */
export const unclearNames: Rule = (m) => {
  const out: Finding[] = [];
  const add = (file: string, line: number, subject: string, what: string, name: string) =>
    out.push({
      rule: "unclear-name",
      severity: "minor",
      file,
      line,
      subject,
      message: `${what} \`${name}\` does not say what it is for. Names are the cheapest documentation a reviewer gets.`,
      fix: "Rename it after its role in the domain (what it holds or what it does), not its shape.",
      lesson: "CUR L2 · Naming",
    });
  for (const c of m.classes) {
    if (VAGUE_CLASS.has(c.name.toLowerCase()) || /(Helper|Utils?)$/.test(c.name)) add(c.file, c.line, c.name, "The class name", c.name);
    for (const meth of c.methods) {
      if (meth.isCtor || meth.isDtor || meth.isOperator) continue;
      if (VAGUE_MEMBER.has(meth.name.toLowerCase())) add(c.file, meth.line, c.name, "The method name", `${c.name}::${meth.name}`);
    }
    for (const f of c.fields) {
      const n = bare(f.name);
      if (VAGUE_MEMBER.has(n.toLowerCase())) add(c.file, f.line, c.name, "The field name", `${c.name}::${f.name}`);
    }
  }
  return out;
};

/** A static accessor handing out a mutable reference or pointer to its own class is a global variable with a nicer name: every caller that reaches for it depends on it invisibly, and tests cannot swap it. */
export const singletonInstance: Rule = (m) =>
  m.classes.flatMap((c) =>
    c.methods
      .filter((x) => x.isStatic && x.returnsMutableIndirect && x.returnsOwnType && !x.isCtor && !x.isDeleted)
      .map((x) => ({
        rule: "singleton-instance",
        // A minor: a Meyers singleton wired in at the composition root is sometimes the right call (CUR L3); the smell is reaching it from everywhere.
        severity: "minor" as const,
        file: c.file,
        line: x.line,
        subject: c.name,
        message: `${c.name}::${x.name}() hands out one mutable global ${c.name}. Every caller depends on it without saying so, state leaks between tests, and no test can substitute a fake.`,
        fix: "Create the object once at the composition root and pass it (or an interface it implements) through constructors; read-only settings can be passed by value or const reference.",
        lesson: "CUR L3 · Singleton and dependency injection",
      })),
  );

/** A `bool` parameter makes the call site unreadable (`insert(3, "x", false)`) and usually means the function does two jobs, chosen by the caller. Setters are exempt (`setVisible(bool)` is the value, not a mode); overrides are judged at their base. */
const SETTER = /^set[A-Z_]/;
export const booleanFlagParam: Rule = (m) => {
  const out: Finding[] = [];
  const flagged = (ps: { type: string; byValue: boolean }[]) => ps.filter((p) => p.byValue && p.type === "bool").length;
  const add = (file: string, line: number, subject: string | undefined, name: string, n: number) =>
    out.push({
      rule: "boolean-flag-param",
      severity: "minor",
      file,
      line,
      subject,
      message: `${name} takes ${n === 1 ? "a `bool` flag" : `${n} \`bool\` flags`}. A call such as \`${name.split("::").pop()}(..., true)\` cannot be read without the declaration, and the flag usually selects between two behaviours in one body.`,
      fix: "Split it into two well-named functions, or turn the choice into an object: a Command per action (with its own undo), a State per mode, or a small enum when it really is one behaviour with an option.",
      lesson: "CUR L4 · Command and State (flag arguments)",
    });
  for (const c of m.classes) {
    for (const x of c.methods) {
      if (x.isCtor || x.isDtor || x.isOperator || x.isOverride || x.isDeleted || SETTER.test(x.name)) continue;
      const n = flagged(x.params);
      if (n > 0) add(c.file, x.line, c.name, `${c.name}::${x.name}`, n);
    }
  }
  for (const f of m.files) {
    for (const fn of f.functions) {
      if (fn.owner || SETTER.test(fn.name)) continue;
      const n = flagged(fn.params);
      if (n > 0) add(f.file, fn.line, undefined, fn.name, n);
    }
  }
  return out;
};

/** Shortest run that is reported. Pairs are left alone: (key, value), (x, y) and (from, to) are so common, and so often conventional, that flagging them buries the real cases; three adjacent ints or strings rarely have an order anyone remembers. */
export const SWAPPABLE_RUN = 3;

/** Built-in scalars and plain strings: two adjacent parameters of one of these types compile in either order. `bool` is left to `boolean-flag-param`. */
const SWAPPABLE_TYPES = new Set([
  "int", "long", "short", "unsigned", "double", "float", "char", "size_t", "ptrdiff_t",
  "int8_t", "int16_t", "int32_t", "int64_t", "uint8_t", "uint16_t", "uint32_t", "uint64_t", "string", "string_view",
]);

/** Longest run of adjacent parameters sharing one swappable type, with that type. */
export function swappableRun(params: { valueType: string }[]): { length: number; type: string } {
  let best = { length: 0, type: "" };
  let run = 0;
  for (let i = 0; i < params.length; i++) {
    const t = params[i].valueType;
    run = SWAPPABLE_TYPES.has(t) && i > 0 && params[i - 1].valueType === t ? run + 1 : SWAPPABLE_TYPES.has(t) ? 1 : 0;
    if (run >= 2 && run > best.length) best = { length: run, type: t };
  }
  return best;
}

/** Adjacent parameters of the same primitive type (`transfer(std::string from, std::string to, long long cents)`) can be passed in the wrong order and still compile (C++ Core Guidelines I.24); it is the visible symptom of primitive obsession. Overrides are judged at their base, out-of-class definitions at their declaration. */
export const swappableParams: Rule = (m) => {
  const out: Finding[] = [];
  const add = (file: string, line: number, subject: string | undefined, name: string, run: { length: number; type: string }) =>
    out.push({
      rule: "swappable-params",
      severity: "minor",
      file,
      line,
      subject,
      message: `${name} takes ${run.length} adjacent \`${run.type}\` parameters. Swapping two of them at a call site still compiles and silently does the wrong thing, and every caller must re-check what each raw value means.`,
      fix: "Give the values types that carry their meaning and their rules (an `AccountId`, a `Money` with its currency, a `Percent`), validated once when they are made; or pass a small named struct. Fine as is when the order is a strong convention (x, y) or the operation is symmetric.",
      lesson: "CUR L2 · Value types (primitive obsession)",
    });
  for (const c of m.classes) {
    for (const x of c.methods) {
      if (x.isDtor || x.isOperator || x.isOverride || x.isDeleted) continue;
      const run = swappableRun(x.params);
      if (run.length >= SWAPPABLE_RUN) add(c.file, x.line, c.name, x.isCtor ? `The ${c.name} constructor` : `${c.name}::${x.name}`, run);
    }
  }
  for (const f of m.files) {
    for (const fn of f.functions) {
      if (fn.owner) continue;
      const run = swappableRun(fn.params);
      if (run.length >= SWAPPABLE_RUN) add(f.file, fn.line, undefined, fn.name, run);
    }
  }
  return out;
};

/** Distinct members of one other class a method must reach for before it counts as envious (ATFD in Lanza and Marinescu's detection strategy). */
export const FEATURE_ENVY_MEMBERS = 4;

/** A method that reads a parameter's members far more than its own class's (`fee(const Rental& r)` asking `r` for its days, rate, tier and due date) is behaviour sitting in the wrong class: every change to the data's rules is made away from the data. Reported when a member function reaches at least 4 distinct members of one parameter whose type is a class in the reviewed files, and those accesses are more than twice its uses of its own members and `this` (locality below one third). Constructors, operators, overrides and functions taking two parameters of the envied type are exempt: a constructor copying from a config, a comparator `better(a, b)` and a Visitor's `visit` read another object by design. */
export const featureEnvy: Rule = (m) => {
  const out: Finding[] = [];
  for (const b of m.files.flatMap((f) => f.bodies)) {
    const own = b.owner ? m.classes.find((c) => c.name === b.owner) : undefined;
    if (!own || b.name === own.name || b.name.startsWith("operator") || b.name.startsWith("~")) continue;
    if (own.methods.some((x) => x.name === b.name && (x.isOverride || x.isOperator))) continue;
    const ownNames = new Set([...own.fields.map((x) => x.name), ...own.methods.filter((x) => !x.isCtor && !x.isDtor).map((x) => x.name), "this"]);
    const ownUses = Object.entries(b.bareIds).reduce((n, [id, k]) => n + (ownNames.has(id) ? k : 0), 0);
    let worst: { param: string; type: string; reads: number; members: string[] } | undefined;
    for (const p of b.params) {
      if (!p.name || !p.baseType || p.baseType === own.name || !m.classes.some((c) => c.name === p.baseType)) continue;
      if (b.params.filter((q) => q.baseType === p.baseType).length > 1) continue; // a comparison or relation (`better(a, b)`) reads both sides by design
      const reads = b.reaches[p.name] ?? [];
      const members = [...new Set(reads)];
      if (members.length >= FEATURE_ENVY_MEMBERS && reads.length > 2 * ownUses && (!worst || reads.length > worst.reads)) worst = { param: p.name, type: p.baseType, reads: reads.length, members };
    }
    if (!worst) continue;
    out.push({
      rule: "feature-envy",
      severity: "minor",
      file: b.file,
      line: b.line,
      subject: own.name,
      message: `${own.name}::${b.name} reaches into \`${worst.param}\` (${worst.type}) ${worst.reads} times for ${worst.members.length} members (${worst.members.slice(0, 5).map((x) => `\`${x}\``).join(", ")}${worst.members.length > 5 ? ", ..." : ""}) and uses its own class ${ownUses} time${ownUses === 1 ? "" : "s"}. The rule lives away from the data it reads, so ${worst.type} cannot keep it consistent.`,
      fix: `Move the computation onto ${worst.type} (tell it what you need instead of asking for its parts), and keep in ${own.name} only the part that needs ${own.name}'s own state, passed in as an argument. Fine as is when ${own.name} is a deliberate outside view: a Visitor, a serializer, or a policy that must vary independently of the data.`,
      lesson: "CUR L2 · Feature envy (tell, don't ask)",
    });
  }
  return out;
};

/** Callback slots in one class before it reads as hand-wired events rather than one injected function. */
export const CALLBACK_SLOTS = 3;

/** A class that announces its events through several `std::function` members (`onLow`, `onOut`, `onBack`) gives each event exactly one listener: a second subscriber silently replaces the first, so the wiring code grows into lambdas that call several objects, check flags and capture `this`. One or two injected functions (a clock, a comparator) are ordinary dependency injection and are not reported; containers of callbacks are already subscriber lists. */
export const callbackSlots: Rule = (m) => {
  const out: Finding[] = [];
  for (const c of m.classes) {
    const slots = c.fields.filter((f) => f.isCallback && !f.isStatic);
    if (slots.length < CALLBACK_SLOTS) continue;
    out.push({
      rule: "callback-slots",
      severity: "minor",
      file: c.file,
      line: slots[0].line,
      subject: c.name,
      message: `${c.name} announces its events through ${slots.length} single \`std::function\` slots (${slots.slice(0, 4).map((f) => `\`${f.name}\``).join(", ")}${slots.length > 4 ? ", ..." : ""}). Each event can have one listener: assigning a second silently replaces the first, so every new reaction is another edit to the wiring lambdas.`,
      fix: `Give ${c.name} a subscriber list (Observer): an interface with a virtual destructor and one notification taking an event value, subscribe/unsubscribe, delivery in subscription order, and a copy of the list while notifying so a listener may leave. Keep a single \`std::function\` when there really is one collaborator (a clock, a policy).`,
      lesson: "CUR L5 · Observer (callback tangles)",
    });
  }
  return out;
};

export const RULES: Rule[] = [virtualDestructor, rawNew, publicMutableFields, objectSlicing, missingOverride, godClass, deepInheritance, longFunction, typeTagSwitch, dynamicCastChain, singletonInstance, booleanFlagParam, swappableParams, featureEnvy, callbackSlots, nonConstGetter, magicNumbers, unclearNames];
