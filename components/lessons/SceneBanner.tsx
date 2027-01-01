"use client";
import { useEffect, useRef } from "react";
import { ARCHIPELAGO_SCENE } from "@/game/battle/archipelagoArt";
import { CAVERNS_SCENE } from "@/game/battle/cavernsArt";
import { CITADEL_SCENE } from "@/game/battle/citadelArt";
import { HARBOR_SCENE } from "@/game/battle/harborArt";
import { FORGE_SCENE } from "@/game/battle/forgeArt";
import { HEIGHTS_SCENE } from "@/game/battle/heightsArt";
import { JUNCTION_SCENE } from "@/game/battle/junctionArt";
import { BADLANDS_SCENE } from "@/game/battle/badlandsArt";
import { OBSERVATORY_SCENE } from "@/game/battle/observatoryArt";
import { VAULTS_SCENE } from "@/game/battle/vaultsArt";
import { MIRRORS_SCENE } from "@/game/battle/mirrorsArt";
import { RAMPARTS_SCENE } from "@/game/battle/rampartsArt";
import { SCENE_H, SCENE_W, sceneRGBA, type PaintedScene } from "@/game/battle/paint";

/** Districts that have a painted scene. The others show no banner until their art lands. */
const SCENES: Record<string, { label: string; art: PaintedScene; focus: string }> = {
  H2: { label: "Network Heights", art: HEIGHTS_SCENE, focus: "50% 10%" },
  H3: { label: "Load Balancer Junction", art: JUNCTION_SCENE, focus: "50% 5%" },
  H4: { label: "Cache Caverns", art: CAVERNS_SCENE, focus: "50% 60%" },
  H5: { label: "Data Vaults", art: VAULTS_SCENE, focus: "50% 20%" },
  H6: { label: "Shard Archipelago", art: ARCHIPELAGO_SCENE, focus: "50% 45%" },
  H7: { label: "Replication Mirrors", art: MIRRORS_SCENE, focus: "50% 24%" },
  H8: { label: "Message Harbor", art: HARBOR_SCENE, focus: "50% 22%" },
  H9: { label: "API Forge", art: FORGE_SCENE, focus: "50% 40%" },
  H10: { label: "Consensus Citadel", art: CITADEL_SCENE, focus: "50% 0%" },
  H11: { label: "Reliability Ramparts", art: RAMPARTS_SCENE, focus: "50% 6%" },
  H12: { label: "Observatory and Security Gate", art: OBSERVATORY_SCENE, focus: "50% 4%" },
  H13: { label: "Platform Port and Big Data Badlands", art: BADLANDS_SCENE, focus: "50% 6%" },
};

/** The district's battle backdrop as a strip across the top of a lesson. Holds still under reduced motion. */
export function SceneBanner({ level }: { level: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = SCENES[level];
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!scene || !g) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frames = Array.from({ length: still ? 1 : scene.art.frames }, (_, f) => new ImageData(sceneRGBA(scene.art, f), SCENE_W, SCENE_H));
    let i = 0;
    g.putImageData(frames[0], 0, 0);
    if (still) return;
    const timer = setInterval(() => g.putImageData(frames[++i % frames.length], 0, 0), 320);
    return () => clearInterval(timer);
  }, [scene]);
  if (!scene) return null;
  return <canvas ref={ref} width={SCENE_W} height={SCENE_H} role="img" aria-label={scene.label} style={{ objectPosition: scene.focus }} className="panel h-28 w-full object-cover [image-rendering:pixelated] sm:h-40" />;
}
