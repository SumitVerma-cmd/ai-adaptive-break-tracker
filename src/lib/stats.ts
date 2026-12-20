import type { BreakRecord, FocusSessionRecord, MinuteSample, RecRecord } from "./types";

export const DAY_MS = 86_400_000;

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export interface DayRow {
  day: number;
  label: string;
  focusMin: number;
  sessions: number;
  completed: number;
  breaks: number;
  avgSessionMin: number;
}

export function dayRows(sessions: FocusSessionRecord[], breaks: BreakRecord[], from: number, to: number): DayRow[] {
  const rows: DayRow[] = [];
  for (let d = startOfDay(from); d <= to; d += DAY_MS) {
    const end = d + DAY_MS;
    const ss = sessions.filter((s) => s.startedAt >= d && s.startedAt < end);
    const bb = breaks.filter((b) => b.startedAt >= d && b.startedAt < end && b.kind !== "away" && b.durationSec >= 10);
    const focusSec = ss.reduce((a, s) => a + s.durationSec, 0);
    rows.push({
      day: d,
      label: new Date(d).toLocaleDateString([], { month: "short", day: "numeric" }),
      focusMin: Math.round(focusSec / 60),
      sessions: ss.length,
      completed: ss.filter((s) => s.completed).length,
      breaks: bb.length,
      avgSessionMin: ss.length ? Math.round(focusSec / 60 / ss.length) : 0,
    });
  }
  return rows;
}

export interface SeriesPoint {
  t: number;
  v: number;
}

/** Averages a numeric sample field into fixed buckets; only recorded samples contribute. */
export function bucketSeries(
  samples: MinuteSample[],
  from: number,
  to: number,
  pick: (s: MinuteSample) => number | null,
  bucketMs: number
): SeriesPoint[] {
  const acc = new Map<number, { sum: number; n: number }>();
  for (const s of samples) {
    if (s.t < from || s.t > to) continue;
    const v = pick(s);
    if (v === null || !Number.isFinite(v)) continue;
    const k = Math.floor(s.t / bucketMs) * bucketMs;
    const a = acc.get(k) ?? { sum: 0, n: 0 };
    a.sum += v;
    a.n++;
    acc.set(k, a);
  }
  return [...acc.entries()].sort((a, b) => a[0] - b[0]).map(([t, a]) => ({ t, v: Math.round((a.sum / a.n) * 10) / 10 }));
}

export function bucketFor(from: number, to: number): number {
  const span = to - from;
  if (span <= 2 * DAY_MS) return 10 * 60_000;
  if (span <= 8 * DAY_MS) return 60 * 60_000;
  return DAY_MS;
}

export function recCounts(recs: RecRecord[]) {
  const c = { accepted: 0, postponed: 0, dismissed: 0, expired: 0, pending: 0 };
  for (const r of recs) c[r.status]++;
  return c;
}
