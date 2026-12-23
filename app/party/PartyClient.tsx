"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Ticks } from "@/components/mock/Ticks";
import { SpriteCanvas } from "@/components/sprites/SpriteCanvas";
import type { SpriteDef } from "@/game/sprites/pixel";
import { rusted } from "@/game/sprites/rust";
import { DESIGN_PROBLEMS, PATTERNLINGS, hasGlobalStateDebuff, levelFromMastery, patternlingRust, polishProblem, problemById, recordDuel, rustyPatternlings, stageForLevel, starterParty, startBattle, pick, type BattleState, type PartyState, type PickOutcome } from "@/lib/patterns";
import { setParty } from "@/lib/save/party";
import { persist as persistSave } from "@/lib/save/persist";
import type { SrsCard } from "@/lib/save/schema";
import { indexedDbSaveStore, loadSave } from "@/lib/save/store";

const EFFECT_LABEL = { super: "Super effective!", neutral: "Works, but heavy", weak: "Not very effective" } as const;

const RUST_LABEL = ["", "Dusty", "Rusty"] as const;

export function PartyClient() {
  const grid = useRef<HTMLElement>(null);
  const [srs, setSrs] = useState<Record<string, SrsCard>>({});
  const [now, setNow] = useState(0);
  const [sprites, setSprites] = useState<Readonly<Record<string, SpriteDef>> | null>(null);
  const [party, setPartyState] = useState<PartyState>(starterParty());
  const [persist, setPersist] = useState<"loading" | "ok" | "off">("loading");
  const [problemId, setProblemId] = useState(DESIGN_PROBLEMS[0].id);
  const [battle, setBattle] = useState<BattleState>(() => startBattle(DESIGN_PROBLEMS[0].id));
  const [last, setLast] = useState<PickOutcome | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { data, warning } = await loadSave(indexedDbSaveStore(), Date.now());
        if (!live) return;
        setPartyState(data.party);
        setSrs(data.srs);
        setNow(Date.now());
        setPersist(warning ? "off" : "ok");
      } catch {
        if (live) setPersist("off");
      }
    })();
    void import("@/game/sprites/patternlings").then(
      (m) => live && setSprites(m.PATTERNLING_SPRITES),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  const problem = problemById(problemId)!;
  const at = DESIGN_PROBLEMS.indexOf(problem);
  const nextId = DESIGN_PROBLEMS[(at + 1) % DESIGN_PROBLEMS.length].id;
  const debuff = hasGlobalStateDebuff(party);
  const families = useMemo(() => ["creational", "structural", "behavioural"] as const, []);

  const rusty = useMemo(() => rustyPatternlings(srs, party.owned, now), [srs, party.owned, now]);
  const polish = useMemo(() => polishProblem(srs, party.owned, now), [srs, party.owned, now]);
  /** Each creature as it should be drawn today; weathering a sprite walks every pixel, so it is done once per change. */
  const looks = useMemo(() => {
    if (!sprites) return null;
    return Object.fromEntries(
      Object.entries(sprites).map(([id, def]) => {
        const level = patternlingRust(srs, id, now);
        return [id, level === 0 ? def : rusted(def, level)];
      }),
    );
  }, [sprites, srs, now]);

  const begin = (id: string) => {
    setProblemId(id);
    setBattle(startBattle(id));
    setLast(null);
  };

  const choose = (id: string, at: number) => {
    if (battle.status !== "active" || battle.picks.includes(id)) return;
    const out = pick(battle, party, id);
    setBattle(out.battle);
    setPartyState(out.party);
    setLast(out);
    const first = battle.picks.length === 0;
    if (first) {
      const next = structuredClone(srs);
      recordDuel(next, battle.problemId, id, at);
      setSrs(next);
      setNow(at);
    }
    if (persist === "ok") {
      void persistSave((d) => {
        setParty(d, out.party);
        if (first) recordDuel(d.srs, battle.problemId, id, at);
      }).then((saved) => saved || setPersist("off"));
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-3xl text-[var(--accent)]">Party</h1>
        <Link href="/" className="px-btn flex min-h-11 items-center px-3">
          Home
        </Link>
      </header>
      <p className="text-sm text-white/70">
        Match a Patternling to the design smell. A super effective pick befriends it. Reaching for Solo (Singleton) when it is not the best fit builds the Global State debuff.
      </p>
      {persist === "off" && <p className="text-xs text-amber-300">Storage unavailable: progress will not persist.</p>}
      {debuff && (
        <p className="panel p-3 text-sm text-amber-300" role="status">
          Global State debuff: shared mutable state is leaking into your fights. Non-super hits deal 20% less until you land super picks with other Patternlings.
        </p>
      )}

      {rusty.length > 0 && (
        <section className="panel flex flex-wrap items-center justify-between gap-2 border-[#c0672a] p-3" aria-label="Rust" data-testid="rust-notice">
          <p className="min-w-0 flex-1 text-sm text-[#f0b070]">
            {rusty.length === 1 ? "One Patternling is" : `${rusty.length} Patternlings are`} rusting: overdue or missed in a duel. {polish ? "A right first pick polishes one." : "After a miss, wait ten minutes, then get the first pick right."}
          </p>
          {polish && (
            <button
              className="px-btn px-btn-primary min-h-11 px-4 text-sm"
              onClick={() => {
                begin(polish.id);
                grid.current?.scrollIntoView({ block: "start" });
              }}
              data-testid="polish"
            >
              Polishing duel
            </button>
          )}
        </section>
      )}

      <section ref={grid} className="panel flex flex-col gap-3 p-4" aria-label="Design battle">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-xs text-white/60">
            Design problem {at + 1} of {DESIGN_PROBLEMS.length}
            <select className="mt-1 block min-h-11 w-full border-2 border-slate-500 bg-[#0b1633] px-2 text-base text-white" value={problemId} onChange={(e) => begin(e.target.value)} data-testid="problem-select">
              {DESIGN_PROBLEMS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button className="px-btn min-h-11 px-4 text-sm" onClick={() => begin(nextId)}>
            Next
          </button>
        </div>
        <p className="text-sm text-white/85" data-testid="brief">
          <Ticks text={problem.brief} />
        </p>
        <div className="flex items-center gap-4 text-sm">
          <div className="flex-1">
            <div className="h-3 w-full overflow-hidden border border-white/40 bg-black/40" role="progressbar" aria-label="Foe HP" aria-valuenow={battle.foeHp} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-[var(--accent)] transition-[width] duration-300" style={{ width: `${battle.foeHp}%` }} />
            </div>
            <span className="text-xs text-white/60">Foe HP {battle.foeHp}/100</span>
          </div>
          <span aria-label={`${battle.hearts} hearts left`} data-testid="hearts">
            {"♥".repeat(Math.max(0, battle.hearts)) + "♡".repeat(Math.max(0, 3 - battle.hearts))}
          </span>
        </div>

        {last && (
          <div className="border border-white/30 p-3 text-sm" aria-live="polite" data-testid="result">
            <b className={last.effectiveness === "super" ? "text-emerald-300" : last.effectiveness === "weak" ? "text-red-300" : "text-amber-300"}>
              {EFFECT_LABEL[last.effectiveness]} {last.damage > 0 && `(-${last.damage})`}
            </b>
            {last.recruited && <span className="ml-2 text-[var(--accent-2)]">New friend!</span>}
            {last.debuffed && <span className="ml-2 text-amber-300">(Global State debuff)</span>}
            <p className="mt-1 text-white/80">{last.explanation}</p>
          </div>
        )}
        {battle.status !== "active" && (
          <div className="flex flex-wrap items-center gap-2" role="status">
            <b className={battle.status === "won" ? "text-emerald-300" : "text-red-300"}>{battle.status === "won" ? "Design defended!" : "The smell wins this round."}</b>
            <button className="px-btn px-btn-primary min-h-11 px-3" onClick={() => begin(problemId)}>
              Try again
            </button>
            <button className="px-btn min-h-11 px-3" onClick={() => begin(nextId)}>
              Next problem
            </button>
          </div>
        )}
      </section>

      {families.map((fam) => (
        <section key={fam} aria-label={`${fam} Patternlings`}>
          <h2 className="font-display mb-2 text-lg capitalize text-[var(--accent-2)]">{fam}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {PATTERNLINGS.filter((p) => p.family === fam).map((p) => {
              const owned = party.owned.includes(p.id);
              const lvl = levelFromMastery(party.mastery[p.id] ?? 0);
              const rust = owned ? patternlingRust(srs, p.id, now) : 0;
              const look = looks?.[p.id];
              const tried = battle.picks.includes(p.id);
              return (
                <button key={p.id} className={`px-btn flex min-h-11 items-center gap-3 p-3 text-left ${owned ? "" : "opacity-70"}`} disabled={battle.status !== "active" || tried} onClick={() => choose(p.id, Date.now())}>
                  <span className="block h-16 w-16 shrink-0" aria-hidden>
                    {look && <SpriteCanvas key={look.id} def={look} scale={1} silhouette={owned ? undefined : "#0a1230"} />}
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-sm text-[var(--accent-2)]">
                      {p.name} <span className="text-white/50">· {p.pattern}</span>
                    </span>
                    <span className="text-xs text-white/70">{owned ? `Lv ${lvl} · stage ${stageForLevel(lvl)}` : "Not befriended yet (practice loan)"}</span>
                    {rust > 0 && <span className="text-xs text-[#f0b070]">{RUST_LABEL[rust]}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </main>
  );
}
