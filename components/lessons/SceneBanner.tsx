"use client";
import { useEffect, useRef } from "react";
import { CAVERNS_FRAMES, CAVERNS_H, CAVERNS_W, cavernsRGBA } from "@/game/battle/cavernsArt";

/** Districts that have a painted scene. The others show no banner until their art lands. */
const SCENES: Record<string, { label: string; w: number; h: number; frames: number; paint: (frame: number) => Uint8ClampedArray<ArrayBuffer> }> = {
  H4: { label: "Cache Caverns", w: CAVERNS_W, h: CAVERNS_H, frames: CAVERNS_FRAMES, paint: cavernsRGBA },
};

/** The district's battle backdrop as a strip across the top of a lesson. Holds still under reduced motion. */
export function SceneBanner({ level }: { level: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = SCENES[level];
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!scene || !g) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frames = Array.from({ length: still ? 1 : scene.frames }, (_, f) => new ImageData(scene.paint(f), scene.w, scene.h));
    let i = 0;
    g.putImageData(frames[0], 0, 0);
    if (still) return;
    const timer = setInterval(() => g.putImageData(frames[++i % frames.length], 0, 0), 320);
    return () => clearInterval(timer);
  }, [scene]);
  if (!scene) return null;
  return <canvas ref={ref} width={scene.w} height={scene.h} role="img" aria-label={scene.label} className="panel h-28 w-full object-cover object-[50%_60%] [image-rendering:pixelated] sm:h-40" />;
}
