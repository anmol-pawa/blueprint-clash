// The declaration model Senior Review rules read. Mirrors what the ARCH §2 AST model lists, built from tokens (ADR 0002).

export type Access = "public" | "protected" | "private";
export type Severity = "blocker" | "major" | "minor";

/** A parameter reduced to what the rules need: the plain type name and whether it is passed by value. */
export interface ParamInfo {
  /** Simple type name, or empty when the type has template arguments or is a pointer/reference. */
  type: string;
  byValue: boolean;
  /** Simple type name when passed by value or by `const` lvalue reference (`const std::string&` -> "string"); empty otherwise. */
  valueType: string;
  /** Parameter name, or empty when unnamed. */
  name: string;
  /** Simple type name whatever the passing mode (`const Rental&` -> "Rental"); empty when it has template arguments. */
  baseType: string;
}

export interface MethodInfo {
  name: string;
  line: number;
  access: Access;
  isCtor: boolean;
  isDtor: boolean;
  isVirtual: boolean;
  isOverride: boolean;
  isFinal: boolean;
  isConst: boolean;
  isStatic: boolean;
  isPure: boolean;
  isDefaulted: boolean;
  isDeleted: boolean;
  isOperator: boolean;
  paramCount: number;
  params: ParamInfo[];
  /** The declared return type is plain `void`. */
  returnsVoid: boolean;
  /** Returns a pointer or reference that is not `const`: a deliberate mutable accessor, not a getter. */
  returnsMutableIndirect: boolean;
  /** The declared return type names the enclosing class (e.g. `static Config& instance()`). */
  returnsOwnType: boolean;
  /** Lines of the body when defined in the class; 0 for declarations. */
  bodyLines: number;
}

export interface FieldInfo {
  name: string;
  line: number;
  access: Access;
  isStatic: boolean;
  /** `constexpr`, a `const` object, or a reference member: cannot be reassigned after construction. */
  isImmutable: boolean;
  /** Declared as a `std::function<...>` (not a container of them): one slot that holds one callback. */
  isCallback: boolean;
}

export interface ClassInfo {
  name: string;
  file: string;
  keyword: "class" | "struct";
  line: number;
  endLine: number;
  isFinal: boolean;
  /** Simple names of the base classes (namespaces and template arguments removed). */
  bases: string[];
  methods: MethodInfo[];
  fields: FieldInfo[];
}

/** A function defined outside a class body, e.g. `void Library::borrow(...) { ... }`. */
export interface FunctionDef {
  file: string;
  owner?: string;
  name: string;
  line: number;
  endLine: number;
  params: ParamInfo[];
}

/** What a function body does that the design rules care about (in-class methods and out-of-class definitions alike). */
export interface BodyInfo {
  file: string;
  owner?: string;
  name: string;
  /** Line of the opening brace. */
  line: number;
  bodyLines: number;
  /** Lines of every `dynamic_cast`. */
  dynamicCasts: number[];
  switches: { line: number; expr: string; cases: string[] }[];
  /** The body assigns, increments or calls a well-known mutating member (`push_back`, `erase`, ...). */
  mutates: boolean;
  /** Numeric literals other than 0, 1 and 2 used outside a `const`/`constexpr` declaration or `case` label. */
  magicNumbers: { line: number; text: string }[];
  /** The function's parameters (what `feature-envy` checks the body's member accesses against). */
  params: ParamInfo[];
  /** Member names reached through each root identifier (`rental.days()` -> rental: ["days"]), one entry per access. */
  reaches: Record<string, string[]>;
  /** Uses of identifiers that are not themselves members of something (`rate_`, `total()`, `this`), counted per name. */
  bareIds: Record<string, number>;
}

export interface NewExpr {
  file: string;
  line: number;
  /** True when the `new` result is handed straight to an owning wrapper (`unique_ptr<T>(new T)`, `.reset(new T)`). */
  owned: boolean;
}

export interface FileModel {
  file: string;
  classes: ClassInfo[];
  functions: FunctionDef[];
  bodies: BodyInfo[];
  news: NewExpr[];
}

export interface Finding {
  rule: string;
  severity: Severity;
  file: string;
  line: number;
  /** The class the finding is about, when there is one. */
  subject?: string;
  message: string;
  /** What to do about it. */
  fix: string;
  /** The lesson that explains the rule (GDD §5.3 step 5). */
  lesson: string;
}
