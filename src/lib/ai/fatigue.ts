import type { BreakKind, RiskState } from "../types";

// Transparent, weighted statistical fatigue-risk model. No randomness: every number shown in the
// UI is derived from measured inputs, and each component reports *why* it contributes.
//
//   risk = 100 × Σ(weight_i × component_i) / Σ(weight_i of available components)
//
// Components are 0..1. Sensors that are switched off are excluded and the weights renormalised.
// This is a behavioural indicator, NOT a medical measurement.

export interface RiskWeights {
  blink: number;
  posture: number;
  typing: number;
  duration: number;
  pattern: number;
}

export const DEFAULT_WEIGHTS: RiskWeights = {
  blink: 0.3,
  posture: 0.15,
  typing: 0.15,
  duration: 0.3,
  pattern: 0.1,
};

export interface RiskThresholds {
  attention: number;
  fatigue: number;
  breakAt: number;
}

export interface RiskInputs {
  blink: {
    available: boolean;
    rate: number | null;
    baselineMean: number;
    baselineSd: number;
    personalized: boolean;
    lowSec: number; // continuous seconds with reduced blink rate
  };
  posture: {
    available: boolean;
    deviationDeg: number | null;
    thresholdDeg: number;
    sustainedSec: number;
    sustainLimitSec: number;
  };
  typing: {
    available: boolean;
    recentInterval: number | null;
    baselineInterval: number | null;
  };
  workSec: number; // continuous active work since last break
  postponedRecent: number; // postponed/dismissed recommendations in the last 3 hours
  sensitivity: "low" | "medium" | "high";
  thresholds: RiskThresholds;
  weights?: RiskWeights;
}

export interface RiskComponent {
  key: keyof RiskWeights;
  label: string;
  value: number; // 0..1
  weight: number;
  available: boolean;
  detail: string;
}

export interface RiskOutput {
  score: number; // 0..100
  state: RiskState;
  components: RiskComponent[];
  active: RiskComponent[]; // components at or above the indicator level
  headline: string;
  reasons: string[];
  kind: BreakKind;
  confidence: "low" | "medium" | "high";
  z: { blink: number | null; typing: number | null };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const SENS_MULT = { low: 1.25, medium: 1, high: 0.8 } as const;
export const INDICATOR_LEVEL = 0.4;

export function assessRisk(inp: RiskInputs): RiskOutput {
  const w = inp.weights ?? DEFAULT_WEIGHTS;
  const mult = SENS_MULT[inp.sensitivity];
  const comps: RiskComponent[] = [];

  // --- blink: relative drop vs baseline + persistence of the reduced state ---
  let blinkZ: number | null = null;
  {
    const b = inp.blink;
    let value = 0;
    let detail = "Camera off or no stable face yet";
    if (b.available && b.rate !== null && b.baselineMean > 0) {
      const drop = (b.baselineMean - b.rate) / b.baselineMean; // 0.3 => 30 % below baseline
      blinkZ = (b.baselineMean - b.rate) / Math.max(b.baselineSd, 0.15 * b.baselineMean);
      const dropScore = clamp01((drop - 0.15 * mult) / (0.5 * mult));
      const persist = clamp01(b.lowSec / 300);
      value = clamp01(0.65 * dropScore + 0.35 * persist * (dropScore > 0 ? 1 : 0));
      detail = `${b.rate.toFixed(0)}/min vs ${b.personalized ? "baseline" : "reference"} ${b.baselineMean.toFixed(0)}/min (${drop >= 0 ? "−" : "+"}${Math.abs(drop * 100).toFixed(0)}%)`;
    } else if (b.available) {
      detail = "Collecting blink data (needs ~15 s of face time)";
    }
    comps.push({ key: "blink", label: "Blink rate", value, weight: w.blink, available: b.available && b.rate !== null, detail });
  }

  // --- posture: sustained deviation from personal baseline ---
  {
    const p = inp.posture;
    let value = 0;
    let detail = "Camera off";
    if (p.available) {
      const dev = p.deviationDeg ?? 0;
      const mag = clamp01((dev - p.thresholdDeg * 0.5) / p.thresholdDeg);
      const dur = clamp01(p.sustainedSec / (p.sustainLimitSec * 2 * mult));
      value = clamp01(mag * 0.4 + dur * 0.6) * (p.sustainedSec > 0 ? 1 : 0.3);
      detail = `${dev.toFixed(0)}° from baseline, deviated for ${formatDur(p.sustainedSec)}`;
    }
    comps.push({ key: "posture", label: "Head posture", value, weight: w.posture, available: p.available, detail });
  }

  // --- typing rhythm slowdown ---
  let typingZ: number | null = null;
  {
    const t = inp.typing;
    let value = 0;
    let detail = "Keyboard monitoring off or not enough typing";
    const ok = t.available && t.recentInterval !== null && t.baselineInterval !== null && t.baselineInterval > 0;
    if (ok) {
      const slow = t.recentInterval! / t.baselineInterval! - 1;
      typingZ = slow;
      value = clamp01((slow - 0.15 * mult) / (0.6 * mult));
      detail = `mean interval ${t.recentInterval!.toFixed(0)} ms vs baseline ${t.baselineInterval!.toFixed(0)} ms (${slow >= 0 ? "+" : ""}${(slow * 100).toFixed(0)}%)`;
    }
    comps.push({ key: "typing", label: "Typing cadence", value, weight: w.typing, available: !!ok, detail });
  }

  // --- continuous working duration (always available) ---
  {
    const min = inp.workSec / 60;
    const value = clamp01((min - 25 * mult) / (50 * mult));
    comps.push({
      key: "duration",
      label: "Work duration",
      value,
      weight: w.duration,
      available: true,
      detail: `${formatDur(inp.workSec)} without a break`,
    });
  }

  // --- break pattern: recent postponements (always available) ---
  {
    const value = clamp01(inp.postponedRecent / 4);
    comps.push({
      key: "pattern",
      label: "Break pattern",
      value,
      weight: w.pattern,
      available: true,
      detail: `${inp.postponedRecent} postponed/dismissed in the last 3 h`,
    });
  }

  const avail = comps.filter((c) => c.available);
  const wsum = avail.reduce((a, c) => a + c.weight, 0);
  const score = wsum > 0 ? (100 * avail.reduce((a, c) => a + c.weight * c.value, 0)) / wsum : 0;
  const active = avail.filter((c) => c.value >= INDICATOR_LEVEL);

  const th = inp.thresholds;
  const long = inp.workSec >= 90 * 60;
  let state: RiskState = "Normal";
  if ((score >= th.breakAt && active.length >= 2) || (long && score >= th.fatigue)) state = "Break Recommended";
  else if (score >= th.fatigue && active.length >= 1) state = "Possible Screen Fatigue";
  else if (score >= th.attention) state = "Attention Needed";

  const sensors = avail.filter((c) => c.key === "blink" || c.key === "posture" || c.key === "typing").length;
  const confidence = sensors >= 2 ? "high" : sensors === 1 ? "medium" : "low";

  // choose the kind of break
  const blinkC = comps[0];
  const others = active.filter((c) => c.key !== "blink");
  let kind: BreakKind = "short";
  if (inp.workSec >= 90 * 60) kind = "long";
  else if (blinkC.available && blinkC.value >= INDICATOR_LEVEL && others.length === 0) kind = "eye";

  const { headline, reasons } = explain(active, comps, kind, state, inp);

  return { score, state, components: comps, active, headline, reasons, kind, confidence, z: { blink: blinkZ, typing: typingZ } };
}

const CLAUSES: Record<keyof RiskWeights, string> = {
  blink: "your blinking frequency has decreased compared with your baseline",
  posture: "your head posture has drifted from your baseline for a sustained period",
  typing: "your typing rhythm has slowed compared with your baseline",
  duration: "you have maintained a sustained working session",
  pattern: "you have postponed recent break recommendations",
};

function explain(
  active: RiskComponent[],
  all: RiskComponent[],
  kind: BreakKind,
  state: RiskState,
  inp: RiskInputs
): { headline: string; reasons: string[] } {
  const reasons = active.sort((a, b) => b.value * b.weight - a.value * a.weight).map((c) => `${c.label}: ${c.detail}`);
  if (active.length === 0) {
    const sensorsOn = all.filter((c) => c.available && c.key !== "duration" && c.key !== "pattern").length;
    return {
      headline:
        state === "Normal"
          ? sensorsOn > 0
            ? "All monitored indicators are within your normal range."
            : `Working for ${formatDur(inp.workSec)}. Enable the camera or keyboard monitoring for personalised signals.`
          : "Several small signals are slightly elevated. Keep an eye on your comfort.",
      reasons,
    };
  }
  const clauses = active.map((c) => CLAUSES[c.key]);
  const joined = clauses.length === 1 ? clauses[0] : clauses.slice(0, -1).join(", ") + ", and " + clauses[clauses.length - 1];
  const sentence = joined.charAt(0).toUpperCase() + joined.slice(1) + ".";
  const advice =
    state === "Normal" || state === "Attention Needed"
      ? " Nothing urgent, but keep an eye on it."
      : kind === "eye"
        ? " Consider taking a short eye break (look ~20 feet away for 20 seconds)."
        : kind === "long"
          ? " Consider taking a longer break away from the screen."
          : " Consider taking a short break.";
  return { headline: sentence + advice, reasons };
}

export function formatDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
