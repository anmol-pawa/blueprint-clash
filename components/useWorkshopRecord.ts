"use client";
import { useEffect, useRef } from "react";
import { persist } from "@/lib/save/persist";
import { recordWorkshop } from "@/lib/save/progress";
import { passedPhase, type FlowState } from "@/lib/workshop/flow";

/** Saves how far a Workshop or mock run got, each time a round is locked in. */
export function useWorkshopRecord(id: string, flow: FlowState): void {
  const saved = useRef(0);
  useEffect(() => {
    const locked = flow.phases.filter((p) => flow.records[p].lockedAtMs !== null).length;
    if (locked <= saved.current) return;
    const first = saved.current === 0;
    saved.current = locked;
    void persist((d) => recordWorkshop(d, id, passedPhase(flow), first));
  }, [id, flow]);
}
