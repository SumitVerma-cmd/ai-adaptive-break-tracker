import { BASELINE_READY, type Baseline } from "../types";

// Personal baseline learning: running mean/variance per indicator, learned from the user's own
// per-minute samples. After calibration only "Normal" minutes keep refining it (slow EMA) so a
// fatigued period never becomes the user's "normal".

export const DEFAULT_BLINK_REFERENCE = { mean: 15, sd: 4 }; // generic adult reference, used until personalised

export function blinkReady(b: Baseline) {
  return b.blink.n >= BASELINE_READY.blink;
}
export function typingReady(b: Baseline) {
  return b.typing.n >= BASELINE_READY.typing;
}

export function blinkBaseline(b: Baseline) {
  if (blinkReady(b)) {
    return { mean: b.blink.mean, sd: Math.max(1.5, Math.sqrt(b.blink.variance)), personalized: true };
  }
  return { ...DEFAULT_BLINK_REFERENCE, personalized: false };
}

function welford(
  s: { n: number; mean: number; variance: number },
  x: number,
  cap: number
): { n: number; mean: number; variance: number } {
  const n = Math.min(s.n + 1, cap);
  const k = 1 / n;
  const d = x - s.mean;
  const mean = s.mean + d * k;
  const variance = s.n === 0 ? 0 : s.variance + (d * (x - mean) - s.variance) * k;
  return { n, mean, variance: Math.max(0, variance) };
}

export function updateBlinkBaseline(b: Baseline, rate: number): Baseline {
  return { ...b, blink: welford(b.blink, rate, 180) };
}

export function updateTypingBaseline(b: Baseline, interval: number): Baseline {
  const w = welford({ n: b.typing.n, mean: b.typing.meanInterval, variance: b.typing.variance }, interval, 180);
  return { ...b, typing: { n: w.n, meanInterval: w.mean, variance: w.variance } };
}

export function calibrationProgress(b: Baseline) {
  return {
    blink: Math.min(1, b.blink.n / BASELINE_READY.blink),
    typing: Math.min(1, b.typing.n / BASELINE_READY.typing),
    posture: b.posture.set ? 1 : 0,
  };
}
