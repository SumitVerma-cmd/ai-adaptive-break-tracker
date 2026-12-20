// Local-only persistence (localStorage). Everything is versioned under the "bf." prefix.

const PREFIX = "bf.";

export const KEYS = {
  settings: "settings",
  baseline: "baseline",
  sessions: "sessions",
  breaks: "breaks",
  samples: "samples",
  recs: "recs",
  stretches: "stretches",
  session: "session",
  keystrokesDay: "keystrokes",
} as const;

export const CAPS = {
  sessions: 2000,
  breaks: 3000,
  samples: 6000,
  recs: 1500,
  stretches: 2000,
};

export function load<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false; // quota exceeded or storage blocked; app keeps working in memory
  }
}

export function remove(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

export function clearAllData(keepSettings: boolean) {
  if (typeof window === "undefined") return;
  const toRemove: string[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k && k.startsWith(PREFIX)) {
      if (keepSettings && k === PREFIX + KEYS.settings) continue;
      toRemove.push(k);
    }
  }
  toRemove.forEach((k) => window.localStorage.removeItem(k));
}

export function cap<T>(arr: T[], max: number): T[] {
  return arr.length > max ? arr.slice(arr.length - max) : arr;
}

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
