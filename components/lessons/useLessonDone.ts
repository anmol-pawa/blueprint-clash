"use client";
import { useEffect, useRef, useState } from "react";
import { indexedDbSaveStore, loadSave, updateSave, type SaveStore } from "@/lib/save/store";

/** Whether a lesson is marked as learned, and how to mark it. `persist` is false when this browser cannot save. */
export function useLessonDone(lessonId: string) {
  const store = useRef<SaveStore | null>(null);
  const [done, setDone] = useState(false);
  const [persist, setPersist] = useState(true);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        store.current = indexedDbSaveStore();
        const { data, warning } = await loadSave(store.current, Date.now());
        if (!live) return;
        setDone(data.lessonsDone.includes(lessonId));
        if (warning) setPersist(false);
      } catch {
        if (live) setPersist(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [lessonId]);

  const markDone = async () => {
    setDone(true);
    const s = store.current;
    if (!s || !persist) return;
    try {
      const { data } = await loadSave(s, Date.now());
      await updateSave(s, data, (d) => {
        if (!d.lessonsDone.includes(lessonId)) d.lessonsDone.push(lessonId);
      }, Date.now());
    } catch {
      setPersist(false);
    }
  };

  return { done, persist, markDone };
}
