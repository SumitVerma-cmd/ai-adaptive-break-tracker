"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Engine, getEngine, type Snapshot } from "./engine";

let serverSnap: Snapshot | null = null;
function getServerSnapshot(): Snapshot {
  if (!serverSnap) serverSnap = new Engine().getSnapshot();
  return serverSnap;
}

/** Subscribes a component to the live engine snapshot (updates ~4×/s). */
export function useSnapshot(): Snapshot {
  const engine = getEngine();
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot, getServerSnapshot);
}

export function useEngineInit() {
  useEffect(() => {
    getEngine().init();
  }, []);
}

export { getEngine };
