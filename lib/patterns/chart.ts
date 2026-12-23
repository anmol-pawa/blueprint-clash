/**
 * The type chart (GDD §5.2): design problems vs Patternlings.
 * A problem lists its best fits, plausible-but-heavier choices (neutral with a
 * YAGNI penalty) and the failure mode shown when a wrong pattern is picked.
 */
import { patternlingById } from "./roster";

export type Effectiveness = "super" | "neutral" | "weak";

export interface DesignProblem {
  id: string;
  /** The monster: a smell or requirement, in the player's words. */
  name: string;
  brief: string;
  best: readonly string[];
  /** Works, but heavier than needed. */
  heavy: readonly string[];
  /** Why a pick is wrong, or merely heavy, keyed by Patternling id; `default` covers the other wrong ones. */
  failure: Readonly<Record<string, string>> & { default: string };
}

export interface Matchup {
  effectiveness: Effectiveness;
  /** Damage multiplier applied to the player's attack. */
  multiplier: number;
  explanation: string;
}

export const MULTIPLIER: Record<Effectiveness, number> = { super: 2, neutral: 1, weak: 0.5 };
/** A heavy-but-working choice is neutral, then shaved by this YAGNI factor. */
export const YAGNI_FACTOR = 0.75;

export function matchup(problem: DesignProblem, patternlingId: string): Matchup {
  const p = patternlingById(patternlingId);
  if (!p) throw new Error(`unknown patternling ${patternlingId}`);
  if (problem.best.includes(patternlingId)) {
    return { effectiveness: "super", multiplier: MULTIPLIER.super, explanation: `${p.name} fits: ${p.solves}` };
  }
  if (problem.heavy.includes(patternlingId)) {
    return {
      effectiveness: "neutral",
      multiplier: MULTIPLIER.neutral * YAGNI_FACTOR,
      explanation: `${p.name} works here, but it is not the best fit. ${problem.failure[patternlingId] ?? p.cost}`,
    };
  }
  return { effectiveness: "weak", multiplier: MULTIPLIER.weak, explanation: problem.failure[patternlingId] ?? problem.failure.default };
}

/** One duel per Patternling, so each can be befriended, can rust and can be polished. Briefs never name the pattern. */
export const DESIGN_PROBLEMS: readonly DesignProblem[] = [
  {
    id: "switch-on-type",
    name: "The Switch Beast",
    brief: "A fee calculator has a switch on vehicle type. Every new vehicle edits it.",
    best: ["chamelstrat"],
    heavy: ["templar", "shapeshift"],
    failure: { default: "That pattern does not remove the type switch, so the next vehicle still edits the same function.", solo: "A single instance of the calculator does nothing about the branching inside it." },
  },
  {
    id: "mode-switch",
    name: "The Flag Swarm",
    brief: "A vending machine tracks its mode in an enum and every method checks it.",
    best: ["shapeshift"],
    heavy: ["chamelstrat"],
    failure: { default: "The flag checks survive: the behaviour still depends on a mode scattered across methods." },
  },
  {
    id: "wrong-interface",
    name: "The Misfit Plug",
    brief: "A third-party payment SDK has a different interface from the one your code expects.",
    best: ["axolink"],
    heavy: ["facadeon", "proxifox"],
    failure: { default: "Callers still cannot use the SDK through the interface they depend on." },
  },
  {
    id: "stacked-options",
    name: "The Combo Hydra",
    brief: "Coffee with any mix of milk, sugar and syrup: a subclass per combination is exploding.",
    best: ["shellcrab"],
    heavy: ["beaverbuild", "chamelstrat"],
    failure: { default: "Combinations still need a new class each; the explosion is not stopped." },
  },
  {
    id: "global-hoard",
    name: "The Lone Logger",
    brief: "Exactly one hardware printer handle may exist in the whole process.",
    best: ["solo"],
    heavy: ["forgebot"],
    failure: { default: "Nothing stops a second instance from being created." },
  },
  {
    id: "hard-wired-new",
    name: "The Hardwired Spawner",
    brief: "An order screen calls `new PdfExporter` in six places. Each customer build must create a different exporter, and the screen should not know which.",
    best: ["forgebot"],
    heavy: ["clonewisp", "chamelstrat"],
    failure: { default: "The screen still names the concrete exporter it creates, so every customer build edits it.", solo: "One shared exporter still has to be created by name somewhere, and now every caller shares its state." },
  },
  {
    id: "telescoping-constructor",
    name: "The Ten-Armed Constructor",
    brief: "A report takes ten settings, seven of them optional. Calls read like `Report(a, 0, 0, true, false, 0, b)`, and some combinations are invalid.",
    best: ["beaverbuild"],
    heavy: ["forgebot"],
    failure: { default: "The caller still has to pass every setting at once, in the right order.", shellcrab: "Wrappers add behaviour to a finished object. The problem is assembling and checking one before it exists." },
  },
  {
    id: "costly-setup",
    name: "The Slow Hatchery",
    brief: "Spawning a monster loads and tunes 200 settings. A level needs 500 monsters that differ from a tuned one only by position.",
    best: ["clonewisp"],
    heavy: ["flytile", "forgebot"],
    failure: { default: "Each monster still pays for the full setup from scratch.", flytile: "Sharing the tuned settings also works when they never change. It asks you to split every monster into shared and own state first." },
  },
  {
    id: "subclass-grid",
    name: "The Grid Monster",
    brief: "Alerts come in three urgencies and go out over four channels. There are already twelve classes, and a fifth channel means three more.",
    best: ["bridgeback"],
    heavy: ["chamelstrat", "shellcrab"],
    failure: { default: "Urgency and channel are still welded together in one hierarchy, so the grid keeps growing." },
  },
  {
    id: "folders-in-folders",
    name: "The Nesting Hoard",
    brief: "A disk tool sums sizes over files and folders, and folders hold folders. Every function starts by asking which of the two it was given.",
    best: ["fractree"],
    heavy: ["visitorb"],
    failure: { default: "Callers still have to tell a single file from a folder and write the recursion themselves.", inchworm: "A traversal can hide the walk, but a file and a folder still have different types to ask for a size." },
  },
  {
    id: "nine-step-checkout",
    name: "The Tangled Backstage",
    brief: "To place an order, every client calls stock, payment, shipping and email in the right order. Three clients get the order wrong.",
    best: ["facadeon"],
    heavy: ["mediowl", "templar"],
    failure: { default: "Each client still has to know all four services and the order to call them in.", proxifox: "A proxy stands in for one object with the same interface. Here one simple call must hide four of them." },
  },
  {
    id: "million-trees",
    name: "The Memory Glutton",
    brief: "A map draws two million trees of twelve species. Each tree object carries its own copy of the species texture, and measured memory is the limit.",
    best: ["flytile"],
    heavy: ["clonewisp"],
    failure: { default: "Every tree still carries its own copy of the texture, so memory does not drop.", clonewisp: "Cloning makes each tree cheaper to create, but a deep copy brings a texture of its own again.", solo: "There are twelve species, not one, and a single global one does not say which tree uses which." },
  },
  {
    id: "heavy-image",
    name: "The Eager Loader",
    brief: "A gallery decodes 300 large images at start-up, though users open about five. The viewer code must keep calling the same `Image` interface.",
    best: ["proxifox"],
    heavy: ["shellcrab", "forgebot"],
    failure: { default: "All 300 images are still decoded up front.", shellcrab: "A wrapper with the same interface is the right shape, but a decorator is handed a finished image. The point here is to control when it is created." },
  },
  {
    id: "polling-screens",
    name: "The Nagging Pollers",
    brief: "Three screens ask the stock service for changes every second. New screens keep arriving, and the service should not know any of them.",
    best: ["owlserver"],
    heavy: ["mediowl"],
    failure: { default: "The screens still have to ask, or the service has to know each of them by name.", commandant: "Turning a request into an object helps to queue or undo it. It does not tell the screens that something changed." },
  },
  {
    id: "undo-button",
    name: "The Irreversible Editor",
    brief: "A drawing editor runs actions straight from its button handlers. Now it needs undo, redo and a replayable history of what was done.",
    best: ["commandant"],
    heavy: ["mementortoise"],
    failure: { default: "The actions are still plain calls: once made, nothing is left to undo or replay.", mementortoise: "Snapshots can restore the picture, but each one costs memory and says nothing about which action was done." },
  },
  {
    id: "copied-skeleton",
    name: "The Copy-Paste Importer",
    brief: "Three importers repeat the same five steps in the same order: open, check, parse, store, report. Only parsing differs, and it never changes at run time.",
    best: ["templar"],
    heavy: ["chamelstrat"],
    failure: { default: "The five steps stay copied in three classes, so a fix to the order is made three times.", chamelstrat: "Injecting a parser also works, and many teams prefer it over inheritance. It pays off most when parsers are swapped at run time, which nobody asked for." },
  },
  {
    id: "exposed-innards",
    name: "The Glass Collection",
    brief: "A playlist hands out its internal linked list so callers can loop over it. Changing the storage to an array now breaks forty call sites.",
    best: ["inchworm"],
    heavy: ["visitorb"],
    failure: { default: "Callers still depend on how the playlist stores its songs.", facadeon: "A simpler front door does not help while the loop still needs the list behind it." },
  },
  {
    id: "approval-ladder",
    name: "The Approval Ladder",
    brief: "An expense goes to the team lead, then the manager, then finance, and the first one allowed to decide does. Each company orders its approvers differently.",
    best: ["antchain"],
    heavy: ["chamelstrat"],
    failure: { default: "The order of approvers is still fixed inside one function, so each company needs its own version.", mediowl: "A hub could route the request, but it would hold every approver's rule, and the order would be buried in it." },
  },
  {
    id: "chatty-widgets",
    name: "The Gossiping Widgets",
    brief: "In a booking form, eight fields update each other directly. The date field alone holds pointers to five others, and no field can be reused.",
    best: ["mediowl"],
    heavy: ["owlserver"],
    failure: { default: "The fields still call each other directly, so none can be reused alone.", owlserver: "Events do remove the pointers. The rules of the form are then spread over the subscribers, and chains of updates are hard to follow." },
  },
  {
    id: "private-snapshot",
    name: "The Forgetful Boss Fight",
    brief: "A game must save a fighter before a risky move and restore it later. The save code must not see or depend on the fighter's private fields.",
    best: ["mementortoise"],
    heavy: ["clonewisp", "commandant"],
    failure: { default: "Nothing captures the fighter's private state without exposing it.", clonewisp: "A full copy can serve as a backup. It is a live fighter that anyone can call or change, not a sealed snapshot." },
  },
  {
    id: "growing-operations",
    name: "The Ever-Longer Shapes",
    brief: "Five shape classes have not changed in years, but every month brings a new operation: export, area, print. Each one edits all five classes.",
    best: ["visitorb"],
    heavy: ["chamelstrat"],
    failure: { default: "Each new operation still edits all five shape classes.", fractree: "A tree lets you treat groups and single shapes alike. The number of operations each class must carry stays the same." },
  },
];

export const problemById = (id: string): DesignProblem | undefined => DESIGN_PROBLEMS.find((p) => p.id === id);
