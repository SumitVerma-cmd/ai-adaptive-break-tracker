import type { BreakRecord, MinuteSample, RecRecord, StretchRecord } from "../types";

// Non-medical burnout *awareness*: counts workload and recovery patterns from recorded
// statistics. It never diagnoses burnout or any mental-health condition.

export type BurnoutStatus = "Balanced" | "Workload Increasing" | "Recovery Recommended";

export interface BurnoutFactor {
  label: string;
  points: number;
  max: number;
  detail: string;
}

export interface BurnoutResult {
  status: BurnoutStatus;
  score: number;
  factors: BurnoutFactor[];
  suggestions: string[];
  hasData: boolean;
}

const DAY = 86_400_000;

export function assessBurnout(
  now: number,
  stretches: StretchRecord[],
  breaks: BreakRecord[],
  recs: RecRecord[],
  samples: MinuteSample[],
  currentWorkSec: number
): BurnoutResult {
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const t0 = startToday.getTime();
  const week = stretches.filter((s) => s.end >= now - 7 * DAY);
  const hasData = week.length > 0 || currentWorkSec > 60;
  const factors: BurnoutFactor[] = [];

  // 1. longest uninterrupted stretch (last 3 days, incl. current)
  const longest = Math.max(currentWorkSec, ...stretches.filter((s) => s.end >= now - 3 * DAY).map((s) => s.durationSec), 0) / 60;
  const p1 = longest >= 120 ? 25 : longest >= 90 ? 15 : longest >= 60 ? 6 : 0;
  factors.push({ label: "Longest uninterrupted stretch", points: p1, max: 25, detail: `${longest.toFixed(0)} min (last 3 days)` });

  // 2. extended working day today
  const workToday = stretches.filter((s) => s.end >= t0).reduce((a, s) => a + s.durationSec, 0) + currentWorkSec;
  const hoursToday = workToday / 3600;
  const p2 = hoursToday >= 9 ? 20 : hoursToday >= 7 ? 12 : hoursToday >= 5 ? 5 : 0;
  factors.push({ label: "Extended working period today", points: p2, max: 20, detail: `${hoursToday.toFixed(1)} h tracked` });

  // 3. workload trend (last 3 days vs the 4 days before)
  const recent = stretches.filter((s) => s.end >= now - 3 * DAY).reduce((a, s) => a + s.durationSec, 0) / 3;
  const prior = stretches.filter((s) => s.end < now - 3 * DAY && s.end >= now - 7 * DAY).reduce((a, s) => a + s.durationSec, 0) / 4;
  let p3 = 0;
  let d3 = "Not enough history yet (needs several days)";
  if (prior > 1800) {
    const ratio = recent / prior;
    p3 = ratio >= 1.4 ? 15 : ratio >= 1.2 ? 8 : 0;
    d3 = `Daily work ${((ratio - 1) * 100).toFixed(0)}% ${ratio >= 1 ? "higher" : "lower"} than the prior 4 days`;
  }
  factors.push({ label: "Workload trend", points: p3, max: 15, detail: d3 });

  // 4. repeatedly postponed breaks
  const rWeek = recs.filter((r) => r.t >= now - 7 * DAY && r.status !== "pending");
  const ignored = rWeek.filter((r) => r.status === "postponed" || r.status === "dismissed" || r.status === "expired").length;
  let p4 = 0;
  let d4 = "No recommendations yet";
  if (rWeek.length >= 3) {
    const ratio = ignored / rWeek.length;
    p4 = ratio >= 0.6 ? 20 : ratio >= 0.4 ? 10 : 0;
    d4 = `${ignored} of ${rWeek.length} recommendations postponed or ignored`;
  }
  factors.push({ label: "Postponed breaks", points: p4, max: 20, detail: d4 });

  // 5. recovery intervals
  const breaksToday = breaks.filter((b) => b.startedAt >= t0 && b.completed && b.durationSec >= 15).length;
  let p5 = 0;
  let d5 = "Not enough work tracked today";
  if (hoursToday >= 1.5) {
    const perHour = breaksToday / hoursToday;
    p5 = perHour < 0.5 ? 20 : perHour < 1 ? 10 : 0;
    d5 = `${breaksToday} completed breaks in ${hoursToday.toFixed(1)} h (${perHour.toFixed(1)}/h)`;
  }
  factors.push({ label: "Recovery intervals", points: p5, max: 20, detail: d5 });

  // 6. declining typing activity
  const typed = samples.filter((s) => s.working && s.keyCpm !== null && s.keyCpm > 0);
  const tToday = typed.filter((s) => s.t >= t0);
  const tPrior = typed.filter((s) => s.t < t0 && s.t >= now - 7 * DAY);
  let p6 = 0;
  let d6 = "Not enough keyboard history";
  if (tToday.length >= 20 && tPrior.length >= 60) {
    const a = tToday.reduce((x, s) => x + (s.keyCpm ?? 0), 0) / tToday.length;
    const b = tPrior.reduce((x, s) => x + (s.keyCpm ?? 0), 0) / tPrior.length;
    const change = b > 0 ? (a - b) / b : 0;
    p6 = change <= -0.25 ? 10 : change <= -0.15 ? 5 : 0;
    d6 = `Typing activity ${(change * 100).toFixed(0)}% vs previous days`;
  }
  factors.push({ label: "Typing activity trend", points: p6, max: 10, detail: d6 });

  const score = factors.reduce((a, f) => a + f.points, 0);
  const status: BurnoutStatus = score >= 55 ? "Recovery Recommended" : score >= 30 ? "Workload Increasing" : "Balanced";

  const suggestions: string[] = [];
  if (p1 > 0) suggestions.push("Split long stretches: stand up or step away for 5 minutes at least once an hour.");
  if (p4 > 0) suggestions.push("Try accepting the next break suggestion instead of postponing it; short breaks are easier to keep than long ones.");
  if (p5 > 0) suggestions.push("Schedule regular recovery: a short break every 45–60 minutes and a longer one at midday.");
  if (p2 > 0) suggestions.push("Today's working period is long. Consider wrapping up non-urgent tasks and leaving a clear stop time.");
  if (p3 > 0) suggestions.push("Your workload has been increasing. Look at whether tasks can be moved or shared.");
  if (p6 > 0) suggestions.push("Typing activity has dropped versus previous days. That can simply mean different work; check how you feel.");
  if (suggestions.length === 0) suggestions.push("Your recorded work and recovery pattern looks balanced. Keep taking regular breaks.");
  if (status === "Recovery Recommended") {
    suggestions.push("If you often feel exhausted or overwhelmed, consider talking to someone you trust or a professional. BlinkFlow cannot assess health conditions.");
  }

  return { status, score, factors, suggestions, hasData };
}
