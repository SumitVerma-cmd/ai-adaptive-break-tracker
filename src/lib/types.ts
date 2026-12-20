// Shared domain types for BlinkFlow. All data here is non-sensitive statistics:
// no typed characters, no camera frames and no images are ever stored.

export type Sensitivity = "low" | "medium" | "high";
export type SessionMode = "pomodoro" | "flow";

export interface Settings {
  cameraEnabled: boolean;
  keyboardEnabled: boolean;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  eyeRuleEnabled: boolean; // 20-20-20 reminders
  postureAlerts: boolean;

  mode: SessionMode;
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  cyclesBeforeLong: number;
  autoStartBreaks: boolean;
  autoResumeFocus: boolean;

  blinkSensitivity: Sensitivity; // how easily subtle blinks are detected
  riskSensitivity: Sensitivity; // how early the AI recommends breaks
  postureThresholdDeg: number;
  postureSustainMin: number;

  attentionThreshold: number;
  fatigueThreshold: number;
  breakThreshold: number;
  postponeMin: number;
  minRecGapMin: number;
}

export const DEFAULT_SETTINGS: Settings = {
  cameraEnabled: false,
  keyboardEnabled: false,
  notificationsEnabled: true,
  soundEnabled: true,
  eyeRuleEnabled: true,
  postureAlerts: true,

  mode: "pomodoro",
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  cyclesBeforeLong: 4,
  autoStartBreaks: true,
  autoResumeFocus: false,

  blinkSensitivity: "high",
  riskSensitivity: "medium",
  postureThresholdDeg: 15,
  postureSustainMin: 2,

  attentionThreshold: 30,
  fatigueThreshold: 50,
  breakThreshold: 70,
  postponeMin: 5,
  minRecGapMin: 15,
};

export type RiskState =
  | "Normal"
  | "Attention Needed"
  | "Possible Screen Fatigue"
  | "Break Recommended";

export type BreakKind = "eye" | "short" | "long" | "away";
export type BreakSource = "manual" | "adaptive" | "pomodoro" | "eye-rule" | "auto";

export interface FocusSessionRecord {
  id: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  plannedSec: number | null;
  completed: boolean;
  mode: SessionMode;
}

export interface BreakRecord {
  id: string;
  startedAt: number;
  durationSec: number;
  plannedSec: number;
  kind: BreakKind;
  source: BreakSource;
  completed: boolean;
}

export interface MinuteSample {
  t: number; // minute start (epoch ms)
  blinkRate: number | null; // blinks/min over the trailing 60 s
  faceSec: number; // seconds with a face visible in the trailing 60 s
  pitch: number | null;
  yaw: number | null;
  roll: number | null;
  postureDev: number | null; // degrees away from personal baseline
  keyCpm: number | null;
  keyInterval: number | null; // mean inter-key interval (ms), active typing only
  risk: number | null;
  working: boolean;
}

export type RecStatus = "pending" | "accepted" | "postponed" | "dismissed" | "expired";

export interface RecRecord {
  id: string;
  t: number;
  kind: BreakKind;
  source: "adaptive" | "20-20-20";
  state: RiskState;
  score: number;
  headline: string;
  reasons: string[];
  status: RecStatus;
}

export interface StretchRecord {
  start: number;
  end: number;
  durationSec: number;
}

export interface Baseline {
  createdAt: number;
  blink: { n: number; mean: number; variance: number };
  typing: { n: number; meanInterval: number; variance: number };
  posture: { pitch: number; yaw: number; roll: number; set: boolean; manual: boolean };
}

export const BASELINE_READY = { blink: 8, typing: 5 };

export function emptyBaseline(): Baseline {
  return {
    createdAt: Date.now(),
    blink: { n: 0, mean: 0, variance: 0 },
    typing: { n: 0, meanInterval: 0, variance: 0 },
    posture: { pitch: 0, yaw: 0, roll: 0, set: false, manual: false },
  };
}

export interface Toast {
  id: string;
  title: string;
  body?: string;
  tone: "info" | "ok" | "warn" | "bad";
  createdAt: number;
}
