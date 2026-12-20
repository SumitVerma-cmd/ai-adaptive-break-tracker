// Sensitive, adaptive blink detection designed for ~30 fps input.
//
// Why the previous approach missed soft blinks: a fixed "eye closed" threshold
// (e.g. blendshape > 0.5 or EAR < 0.2) only fires on full, hard blinks. Here we:
//  1. fuse two independent signals (MediaPipe blink blendshapes + landmark Eye-Aspect-Ratio),
//  2. normalise the EAR against the user's own adaptive "eyes open" level,
//  3. detect a *relative rise* above a slowly-tracked open-eye baseline (not an absolute level),
//  4. use hysteresis + a noise-adaptive threshold, so tiny partial blinks (~0.08 rise) count
//     while jitter does not,
//  5. accept very short events (1-3 frames) because a soft blink lasts only ~60-120 ms.

type Sens = "low" | "medium" | "high";

export const BLINK_MIN_RISE: Record<Sens, number> = {
  high: 0.07,
  medium: 0.12,
  low: 0.2,
};

export interface BlinkEvent {
  t: number;
  durationMs: number;
  peak: number; // closure rise above baseline (0..1)
}

/** Fuses blendshape + landmark signals into one "eyelid closure" value (0 = open, 1 = closed). */
export class EyeSignal {
  private earOpen = 0;

  reset() {
    this.earOpen = 0;
  }

  fuse(blinkBlend: number, lookDown: number, ear: number): number {
    // Slowly-decaying maximum of EAR = this user's "open eye" reference (adapts to distance/camera).
    if (this.earOpen === 0) this.earOpen = ear;
    else if (ear > this.earOpen) this.earOpen += 0.15 * (ear - this.earOpen);
    else this.earOpen += 0.0015 * (ear - this.earOpen);

    const earClosure = this.earOpen > 0 ? clamp01(1 - ear / this.earOpen) : 0;
    // Looking down lowers the eyelids (raises eyeBlink*): remove part of that artefact.
    const bs = clamp01(blinkBlend - 0.45 * lookDown);
    return 0.55 * bs + 0.45 * clamp01(earClosure * 1.25);
  }
}

export class BlinkDetector {
  baseline = 0;
  noise = 0.015;
  state: "open" | "closed" = "open";
  longClosures = 0;
  private init = false;
  private startT = 0;
  private peak = 0;
  private frames = 0;
  private lastBlinkT = -1e9;
  minRise = BLINK_MIN_RISE.high;

  setSensitivity(s: Sens) {
    this.minRise = BLINK_MIN_RISE[s];
  }

  get onThreshold() {
    return Math.max(this.minRise, 3 * this.noise);
  }
  get offThreshold() {
    return this.onThreshold * 0.45;
  }

  reset() {
    this.init = false;
    this.state = "open";
    this.frames = 0;
  }

  update(t: number, c: number): BlinkEvent | null {
    if (!this.init) {
      this.baseline = c;
      this.init = true;
      this.state = "open";
      return null;
    }
    const on = this.onThreshold;
    const d = c - this.baseline;

    if (this.state === "open") {
      if (d >= on) {
        this.state = "closed";
        this.startT = t;
        this.peak = c;
        this.frames = 1;
        return null;
      }
      // follow slow drifts (head tilt, lighting, squinting) but never a blink transient
      this.baseline += (d > 0 ? 0.02 : 0.06) * d;
      this.noise += 0.02 * (Math.abs(d) - this.noise);
      this.noise = Math.min(0.05, Math.max(0.004, this.noise));
      return null;
    }

    // closed / closing
    this.frames++;
    if (c > this.peak) this.peak = c;
    if (d <= this.offThreshold) {
      this.state = "open";
      const dur = t - this.startT;
      const rise = this.peak - this.baseline;
      if (dur <= 700) {
        const valid = this.frames >= 2 || rise >= on * 1.5;
        if (valid && t - this.lastBlinkT >= 110) {
          this.lastBlinkT = t;
          return { t, durationMs: dur, peak: rise };
        }
      } else if (dur <= 2500) {
        this.longClosures++;
      }
      return null;
    }
    if (t - this.startT > 2500) {
      // not a blink: eyes closed / posture change. Re-baseline.
      this.state = "open";
      this.baseline = c;
    }
    return null;
  }
}

function clamp01(x: number) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
