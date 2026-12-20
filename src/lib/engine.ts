// BlinkFlow engine: a client-side singleton that owns the camera pipeline, keyboard monitor,
// adaptive AI, break manager and Pomodoro session controller. It lives outside React so it keeps
// running across page navigation, and uses a Web Worker clock so it keeps running while the tab is
// in the background. React reads it through useSyncExternalStore (see useEngine.ts).

import {
  BASELINE_READY,
  DEFAULT_SETTINGS,
  emptyBaseline,
  type Baseline,
  type BreakKind,
  type BreakRecord,
  type BreakSource,
  type FocusSessionRecord,
  type MinuteSample,
  type RecRecord,
  type RecStatus,
  type RiskState,
  type Settings,
  type StretchRecord,
  type Toast,
} from "./types";
import { CAPS, KEYS, cap, clearAllData, load, save, uid } from "./storage";
import { createTicker, type Ticker } from "./clock";
import {
  notificationPermission,
  playChime,
  primeAudio,
  registerServiceWorker,
  requestNotificationPermission,
  showSystemNotification,
  type NotifPermission,
} from "./notify";
import { FaceMonitor, type CameraError, type CameraStatus, type FrameData } from "./vision/faceMonitor";
import { BlinkDetector, EyeSignal } from "./vision/blinkDetector";
import { median } from "./vision/headPose";
import { KeyboardMonitor, type KeyStats } from "./monitor/keyboard";
import {
  blinkBaseline,
  typingReady,
  updateBlinkBaseline,
  updateTypingBaseline,
  blinkReady,
} from "./ai/baseline";
import { assessRisk, formatDur, type RiskOutput } from "./ai/fatigue";

export const SCOPE_LEN = 360;
const EYE_BREAK_MS = 20_000;
const EYE_RULE_SEC = 20 * 60;

export interface SessionState {
  phase: "idle" | "focus" | "break";
  paused: boolean;
  breakKind: BreakKind | null;
  breakSource: BreakSource | null;
  startedAt: number;
  accumulatedMs: number;
  lastResumeAt: number | null;
  targetMs: number | null;
  cycle: number;
}

export interface SessionView {
  phase: SessionState["phase"];
  paused: boolean;
  running: boolean;
  elapsedSec: number;
  remainingSec: number | null;
  targetSec: number | null;
  progress: number; // 0..1 (0 for count-up flow sessions)
  breakKind: BreakKind | null;
  breakSource: BreakSource | null;
  cycle: number;
  startedAt: number;
}

export type PostureStatus = "No data" | "Aligned" | "Drifting" | "Deviated" | "Sustained";

export interface Snapshot {
  ready: boolean;
  now: number;
  settings: Settings;
  baseline: Baseline;
  monitoringPaused: boolean;
  camera: {
    status: CameraStatus;
    error: CameraError | null;
    fps: number;
    trackFps: number | null;
    resolution: string | null;
    mode: "processor" | "video" | null;
    delegate: "GPU" | "CPU" | null;
    faceDetected: boolean;
    stream: MediaStream | null;
  };
  keyboard: {
    enabled: boolean;
    listening: boolean;
    windowFocused: boolean;
    stats: KeyStats | null;
    slowdown: number | null;
  };
  eyes: {
    rate: number | null;
    blinksSession: number;
    blinksLastMin: number;
    faceSecWindow: number;
    closure: number;
    lowBlinkSec: number;
    longClosures: number;
    lastBlinkAgoSec: number | null;
    pulse: number;
    baselineMean: number;
    baselinePersonal: boolean;
    onThreshold: number;
  };
  posture: {
    has: boolean;
    pitch: number;
    yaw: number;
    roll: number;
    dPitch: number;
    dYaw: number;
    dRoll: number;
    deviation: number;
    status: PostureStatus;
    sustainedSec: number;
    capturing: boolean;
    baselineSet: boolean;
    thresholdDeg: number;
  };
  work: { active: boolean; workSec: number; sinceEyeBreakSec: number; awaySec: number; sensors: boolean };
  risk: RiskOutput;
  session: SessionView;
  activeRec: RecRecord | null;
  postponedUntil: number;
  data: {
    sessions: FocusSessionRecord[];
    breaks: BreakRecord[];
    samples: MinuteSample[];
    recs: RecRecord[];
    stretches: StretchRecord[];
  };
  traces: { blink: { t: number; v: number | null }[]; pose: { t: number; d: number | null }[] };
  toasts: Toast[];
  notifPermission: NotifPermission;
}

interface Bucket {
  sec: number;
  present: number;
  blinks: number;
}

const DAY_KEY = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export class Engine {
  settings: Settings = { ...DEFAULT_SETTINGS };
  baseline: Baseline = emptyBaseline();
  sessions: FocusSessionRecord[] = [];
  breaks: BreakRecord[] = [];
  samples: MinuteSample[] = [];
  recs: RecRecord[] = [];
  stretches: StretchRecord[] = [];
  session: SessionState = idleSession();

  // sensors
  face: FaceMonitor;
  keys: KeyboardMonitor;
  private eyeSignal = new EyeSignal();
  blink = new BlinkDetector();
  scope = { values: new Float32Array(SCOPE_LEN), marks: new Uint8Array(SCOPE_LEN), head: 0, count: 0 };
  private frameListeners = new Set<(f: FrameData) => void>();
  private lastFrameT = 0;
  private hadFace = false;
  private faceLastSeenAt = 0;
  private buckets: Bucket[] = [];
  private blinksSession = 0;
  private lastBlinkAt = 0;
  private blinkPulse = 0;
  private lastClosure = 0;
  private blinkRate: number | null = null;
  private lowBlinkSec = 0;

  // posture
  private pose: { pitch: number; yaw: number; roll: number } | null = null;
  private poseSeenAt = 0;
  private capture: { until: number; p: number[]; y: number[]; r: number[] } | null = null;
  private autoPose: { p: number[]; y: number[]; r: number[] } = { p: [], y: [], r: [] };
  private postureSustained = 0;
  private lastPostureAlertAt = 0;

  // work tracking
  private workSec = 0;
  private sinceEyeBreakSec = 0;
  private awaySec = 0;
  private stretchStart: number | null = null;
  private stretchActive = 0;
  private awayEligible = false;
  private lastActive = false;
  private lastPresent = false;

  // risk + recommendation
  private risk: RiskOutput;
  private activeRec: RecRecord | null = null;
  private postponedUntil = 0;
  private lastRecAt = 0;
  private candidateSince = 0;

  private toasts: Toast[] = [];
  private traces: Snapshot["traces"] = { blink: [], pose: [] };
  private blinkTrace: { t: number; v: number | null }[] = [];
  private poseTrace: { t: number; d: number | null }[] = [];
  private notifPermission: NotifPermission = "default";
  private monitoringPaused = false;
  private ready = false;
  private listeners = new Set<() => void>();
  private snapshot: Snapshot;
  private ticker: Ticker | null = null;
  private tickCount = 0;
  private lastSecond = 0;
  private lastMinute = 0;
  private dayKey = "";
  private lockWanted = false;
  private lockRelease: (() => void) | null = null;

  constructor() {
    this.face = new FaceMonitor({
      onFrame: (f) => this.onFrame(f),
      onChange: () => this.onCameraChange(),
    });
    this.keys = new KeyboardMonitor(() => this.publish());
    this.risk = this.computeRisk(Date.now());
    this.snapshot = this.buildSnapshot();
  }

  // ------------------------------------------------------------------ store plumbing
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.snapshot;

  onFrameData(l: (f: FrameData) => void) {
    this.frameListeners.add(l);
    return () => {
      this.frameListeners.delete(l);
    };
  }

  private publish() {
    this.snapshot = this.buildSnapshot();
    this.listeners.forEach((l) => l());
  }

  // ------------------------------------------------------------------ lifecycle
  init() {
    if (this.ready || typeof window === "undefined") return;
    this.ready = true;
    this.settings = { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>(KEYS.settings, {}) };
    this.baseline = load<Baseline>(KEYS.baseline, emptyBaseline());
    this.sessions = load<FocusSessionRecord[]>(KEYS.sessions, []);
    this.breaks = load<BreakRecord[]>(KEYS.breaks, []);
    this.samples = load<MinuteSample[]>(KEYS.samples, []);
    this.recs = load<RecRecord[]>(KEYS.recs, []).map((r) => (r.status === "pending" ? { ...r, status: "expired" as RecStatus } : r));
    this.stretches = load<StretchRecord[]>(KEYS.stretches, []);
    this.restoreSession();
    this.blink.setSensitivity(this.settings.blinkSensitivity);
    this.dayKey = DAY_KEY();
    const ks = load<{ day: string; keys: number; pauses: number }>(KEYS.keystrokesDay, { day: "", keys: 0, pauses: 0 });
    if (ks.day === this.dayKey) this.keys.resetDaily(ks.keys, ks.pauses);
    this.notifPermission = notificationPermission();
    this.lastSecond = Date.now();
    this.lastMinute = Math.floor(Date.now() / 60000);

    void registerServiceWorker();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", this.onSwMessage);
    }
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("beforeunload", this.onUnload);

    // 4 Hz background-safe clock; 1 Hz logic is derived from it
    this.ticker = createTicker(250, () => this.tick());

    if (this.settings.keyboardEnabled) this.keys.start();
    if (this.settings.cameraEnabled) void this.autoStartCamera();
    this.syncLock();
    this.risk = this.computeRisk(Date.now());
    this.publish();
  }

  private async autoStartCamera() {
    try {
      const perm = await navigator.permissions?.query({ name: "camera" as PermissionName });
      if (perm && perm.state === "granted") {
        await this.face.start();
      }
    } catch {
      /* Permissions API unavailable: user starts the camera manually */
    }
  }

  private onUnload = () => {
    this.persistSession();
    this.face.stop();
  };

  private onVisibility = () => {
    this.publish();
  };

  private onSwMessage = (ev: MessageEvent) => {
    const d = ev.data as { type?: string; action?: string } | undefined;
    if (!d || d.type !== "bf-notification-action") return;
    if (d.action === "start-break") {
      if (this.activeRec) this.acceptRec();
      else this.startBreak("short", "manual");
    } else if (d.action === "postpone") this.postponeRec();
    else if (d.action === "resume-focus") this.startFocus();
  };

  // ------------------------------------------------------------------ clock
  private tick() {
    this.tickCount++;
    const now = Date.now();
    this.tickSession(now);
    if (now - this.lastSecond >= 1000) {
      this.lastSecond = now;
      this.secondly(now);
    }
    this.publish();
  }

  private secondly(now: number) {
    // day rollover
    const dk = DAY_KEY();
    if (dk !== this.dayKey) {
      this.dayKey = dk;
      this.keys.resetDaily(0, 0);
    }

    const inBreak = this.session.phase === "break";
    const cameraOn = this.face.status === "running";
    const ks = this.keys.listening ? this.keys.stats() : null;
    const keyRecent = !!ks && ks.idleSec !== null && ks.idleSec < (cameraOn ? 90 : 120);
    const focusRunning = this.session.phase === "focus" && !this.session.paused;
    const faceRecent = cameraOn && now - this.faceLastSeenAt < 45_000;

    let present: boolean;
    if (cameraOn) present = faceRecent || keyRecent;
    else if (this.keys.listening) {
      // keyboard events are only delivered while the tab is focused: unfocused = unknown, keep state
      present = !this.keys.windowFocused ? this.lastPresent || focusRunning : keyRecent || focusRunning;
    } else present = focusRunning;
    this.lastPresent = present;

    // --- work / away accounting
    if (!inBreak) {
      if (present) {
        if (this.awaySec >= 180 && this.awayEligible) {
          this.breaks = cap([...this.breaks, { id: uid(), startedAt: now - this.awaySec * 1000, durationSec: this.awaySec, plannedSec: this.awaySec, kind: "away", source: "auto", completed: true }], CAPS.breaks);
          save(KEYS.breaks, this.breaks);
        }
        this.awaySec = 0;
        this.awayEligible = false;
        this.workSec++;
        this.sinceEyeBreakSec++;
        this.stretchActive++;
        if (this.stretchStart === null) this.stretchStart = now;
      } else {
        this.awaySec++;
        if (this.awaySec === 120) {
          this.awayEligible = this.stretchActive >= 300;
          this.endStretch(now - 120_000);
          this.workSec = 0;
          this.sinceEyeBreakSec = 0;
          this.lowBlinkSec = 0;
        }
      }
    }
    this.lastActive = present && !inBreak;

    // --- blink statistics
    this.blinkRate = this.computeBlinkRate();
    const bb = blinkBaseline(this.baseline);
    if (this.lastActive && cameraOn && this.blinkRate !== null) {
      if (this.blinkRate < bb.mean * 0.7) this.lowBlinkSec++;
      else if (this.blinkRate > bb.mean * 0.85) this.lowBlinkSec = 0;
    } else if (!this.lastActive) this.lowBlinkSec = 0;
    this.blinkTrace.push({ t: now, v: cameraOn ? this.blinkRate : null });
    if (this.blinkTrace.length > 600) this.blinkTrace.shift();

    // --- posture
    this.updatePosture(now, cameraOn);

    // --- risk
    this.risk = this.computeRisk(now, ks);

    // --- recommendation manager
    this.manageRecs(now, ks);

    // --- minute samples
    const minute = Math.floor(now / 60000);
    if (minute !== this.lastMinute) {
      this.lastMinute = minute;
      this.minuteSample(now, ks);
    }

    // --- housekeeping
    const before = this.toasts.length;
    this.toasts = this.toasts.filter((t) => now - t.createdAt < 9000);
    if (before !== this.toasts.length) this.publish();
    this.traces = { blink: this.blinkTrace.slice(), pose: this.poseTrace.slice() };
    this.updateTitle();
  }

  private updateTitle() {
    if (typeof document === "undefined") return;
    let title = "BlinkFlow";
    const s = this.sessionView(Date.now());
    if (this.activeRec) title = "● Break recommended · BlinkFlow";
    else if (s.phase !== "idle") {
      const t = s.remainingSec ?? s.elapsedSec;
      const mm = String(Math.floor(t / 60)).padStart(2, "0");
      const ss = String(Math.floor(t % 60)).padStart(2, "0");
      title = `${mm}:${ss} ${s.phase === "focus" ? "Focus" : "Break"}${s.paused ? " (paused)" : ""} · BlinkFlow`;
    }
    if (document.title !== title) document.title = title;
  }

  // ------------------------------------------------------------------ vision frames (~30 Hz)
  private onFrame(f: FrameData) {
    if (this.frameListeners.size) this.frameListeners.forEach((l) => l(f));
    const dt = this.lastFrameT ? Math.min(100, f.t - this.lastFrameT) : 0;
    this.lastFrameT = f.t;

    if (!f.face) {
      if (this.hadFace) {
        this.hadFace = false;
        this.blink.reset();
        this.eyeSignal.reset();
      }
      this.pushScope(0, false);
      return;
    }
    this.hadFace = true;
    this.faceLastSeenAt = Date.now();
    const b = this.bucket(f.t);
    b.present += dt;

    const c = this.eyeSignal.fuse(f.blinkBlend, f.lookDown, f.ear);
    this.lastClosure = c;

    const turned = f.pose ? Math.abs(f.pose.yaw) > 40 || Math.abs(f.pose.pitch) > 45 : false;
    let marked = false;
    if (turned) this.blink.reset();
    else {
      const ev = this.blink.update(f.t, c);
      if (ev) {
        marked = true;
        b.blinks++;
        this.blinksSession++;
        this.lastBlinkAt = Date.now();
        this.blinkPulse++;
      }
    }
    this.pushScope(c, marked);

    if (f.pose) {
      const p = this.pose;
      const a = 0.08;
      this.pose = p
        ? { pitch: p.pitch + a * (f.pose.pitch - p.pitch), yaw: p.yaw + a * (f.pose.yaw - p.yaw), roll: p.roll + a * (f.pose.roll - p.roll) }
        : { ...f.pose };
      this.poseSeenAt = Date.now();
      if (this.capture) {
        this.capture.p.push(f.pose.pitch);
        this.capture.y.push(f.pose.yaw);
        this.capture.r.push(f.pose.roll);
        if (Date.now() >= this.capture.until) this.finishCapture();
      }
    }
  }

  private pushScope(v: number, mark: boolean) {
    const s = this.scope;
    s.values[s.head] = v;
    s.marks[s.head] = mark ? 1 : 0;
    s.head = (s.head + 1) % SCOPE_LEN;
    s.count = Math.min(SCOPE_LEN, s.count + 1);
  }

  private bucket(tMs: number): Bucket {
    const sec = Math.floor(tMs / 1000);
    const last = this.buckets[this.buckets.length - 1];
    if (last && last.sec === sec) return last;
    const b = { sec, present: 0, blinks: 0 };
    this.buckets.push(b);
    if (this.buckets.length > 180) this.buckets.shift();
    return b;
  }

  private windowStats() {
    const nowSec = Math.floor(performance.now() / 1000);
    let present = 0;
    let blinks = 0;
    for (const b of this.buckets) {
      if (b.sec > nowSec - 60) {
        present += b.present;
        blinks += b.blinks;
      }
    }
    return { present, blinks };
  }

  private computeBlinkRate(): number | null {
    if (this.face.status !== "running") return null;
    const { present, blinks } = this.windowStats();
    if (present < 15_000) return null;
    return (blinks / present) * 60_000;
  }

  private onCameraChange() {
    if (this.face.status === "off" || this.face.status === "error") {
      this.hadFace = false;
      this.blink.reset();
      this.eyeSignal.reset();
      this.pose = null;
      this.buckets = [];
      this.lastFrameT = 0;
      this.blinkRate = null;
      this.lowBlinkSec = 0;
      this.postureSustained = 0;
      this.scope.count = 0;
      this.scope.values.fill(0);
      this.scope.marks.fill(0);
    }
    this.syncLock();
    this.publish();
  }

  // ------------------------------------------------------------------ posture
  private postureDeltas() {
    const b = this.baseline.posture;
    if (!this.pose || !b.set) return null;
    return { dp: this.pose.pitch - b.pitch, dy: this.pose.yaw - b.yaw, dr: this.pose.roll - b.roll };
  }

  private updatePosture(now: number, cameraOn: boolean) {
    const fresh = cameraOn && this.pose !== null && now - this.poseSeenAt < 3000;
    if (!fresh) {
      this.postureSustained = Math.max(0, this.postureSustained - 3);
      this.poseTrace.push({ t: now, d: null });
    } else {
      // initial automatic baseline from the first ~45 s of face time
      if (!this.baseline.posture.set && this.session.phase !== "break") {
        this.autoPose.p.push(this.pose!.pitch);
        this.autoPose.y.push(this.pose!.yaw);
        this.autoPose.r.push(this.pose!.roll);
        if (this.autoPose.p.length >= 45) {
          this.baseline = {
            ...this.baseline,
            posture: { pitch: median(this.autoPose.p), yaw: median(this.autoPose.y), roll: median(this.autoPose.r), set: true, manual: false },
          };
          save(KEYS.baseline, this.baseline);
          this.autoPose = { p: [], y: [], r: [] };
          this.pushToast({ title: "Posture baseline set", body: "Learned from your first 45 s of camera time. Recalibrate any time from Posture Analysis.", tone: "info" });
        }
      }
      const d = this.postureDeltas();
      if (d) {
        const dev = Math.max(Math.abs(d.dp), Math.abs(d.dy), Math.abs(d.dr));
        if (dev >= this.settings.postureThresholdDeg) this.postureSustained++;
        else this.postureSustained = Math.max(0, this.postureSustained - 3);
        this.poseTrace.push({ t: now, d: d.dp });
      } else this.poseTrace.push({ t: now, d: null });

      const limit = this.settings.postureSustainMin * 60;
      if (
        this.settings.postureAlerts &&
        this.postureSustained >= limit &&
        now - this.lastPostureAlertAt > 10 * 60_000 &&
        this.session.phase !== "break"
      ) {
        this.lastPostureAlertAt = now;
        const dd = this.postureDeltas()!;
        const down = dd.dp > this.settings.postureThresholdDeg;
        void this.alertUser("Posture check", down ? "Your head has been tilted down for a sustained period. Lift your screen or sit back and reset your posture." : "Your head position has drifted from your baseline for a sustained period. Take a moment to reset your posture.", "bf-posture", "warn");
      }
    }
    if (this.poseTrace.length > 600) this.poseTrace.shift();
  }

  startPostureCapture(seconds = 4) {
    if (this.face.status !== "running") {
      this.pushToast({ title: "Camera is off", body: "Start the camera to capture a posture baseline.", tone: "warn" });
      return;
    }
    this.capture = { until: Date.now() + seconds * 1000, p: [], y: [], r: [] };
    this.publish();
  }

  private finishCapture() {
    const c = this.capture;
    this.capture = null;
    if (!c || c.p.length < 10) {
      this.pushToast({ title: "Capture failed", body: "No stable face pose was captured. Face the camera and retry.", tone: "bad" });
      return;
    }
    this.baseline = {
      ...this.baseline,
      posture: { pitch: median(c.p), yaw: median(c.y), roll: median(c.r), set: true, manual: true },
    };
    this.postureSustained = 0;
    save(KEYS.baseline, this.baseline);
    this.pushToast({ title: "Posture baseline saved", body: "Your current head position is now the reference.", tone: "ok" });
    this.publish();
  }

  // ------------------------------------------------------------------ risk
  private computeRisk(now: number, ks: KeyStats | null = null): RiskOutput {
    const bb = blinkBaseline(this.baseline);
    const cameraOn = this.face.status === "running";
    const d = this.postureDeltas();
    const dev = d ? Math.max(Math.abs(d.dp), Math.abs(d.dy), Math.abs(d.dr)) : null;
    const typingAvail = !!ks && this.keys.windowFocused && ks.meanIntervalMs !== null && typingReady(this.baseline);
    const postponedRecent = this.recs.filter(
      (r) => r.t > now - 3 * 3600_000 && (r.status === "postponed" || r.status === "dismissed" || r.status === "expired")
    ).length;
    return assessRisk({
      blink: {
        available: cameraOn,
        rate: this.blinkRate,
        baselineMean: bb.mean,
        baselineSd: bb.sd,
        personalized: bb.personalized,
        lowSec: this.lowBlinkSec,
      },
      posture: {
        available: cameraOn && d !== null,
        deviationDeg: dev,
        thresholdDeg: this.settings.postureThresholdDeg,
        sustainedSec: this.postureSustained,
        sustainLimitSec: this.settings.postureSustainMin * 60,
      },
      typing: {
        available: typingAvail,
        recentInterval: ks?.meanIntervalMs ?? null,
        baselineInterval: typingReady(this.baseline) ? this.baseline.typing.meanInterval : null,
      },
      workSec: this.workSec,
      postponedRecent,
      sensitivity: this.settings.riskSensitivity,
      thresholds: {
        attention: this.settings.attentionThreshold,
        fatigue: this.settings.fatigueThreshold,
        breakAt: this.settings.breakThreshold,
      },
    });
  }

  // ------------------------------------------------------------------ recommendations
  private manageRecs(now: number, ks: KeyStats | null) {
    if (this.session.phase === "break") return;
    if (this.activeRec) {
      if (now - this.activeRec.t > 15 * 60_000) this.resolveRec("expired");
      return;
    }
    if (!this.lastActive) {
      this.candidateSince = 0;
      return;
    }
    if (now < this.postponedUntil) return;

    // in Pomodoro mode the scheduled break is about to start anyway
    const sv = this.sessionView(now);
    if (sv.phase === "focus" && sv.remainingSec !== null && sv.remainingSec <= 120) return;

    const gapOk = now - this.lastRecAt >= this.settings.minRecGapMin * 60_000;
    let source: "adaptive" | "20-20-20" | null = null;
    if (gapOk && this.risk.state === "Break Recommended") source = "adaptive";
    else if (this.settings.eyeRuleEnabled && this.sinceEyeBreakSec >= EYE_RULE_SEC && now - this.lastRecAt >= 5 * 60_000) source = "20-20-20";
    if (!source) {
      this.candidateSince = 0;
      return;
    }
    if (!this.candidateSince) this.candidateSince = now;
    // wait for a natural pause: do not interrupt active typing (max 90 s)
    const typing = !!ks && this.keys.windowFocused && ks.typingNow;
    if (typing && now - this.candidateSince < 90_000) return;
    this.candidateSince = 0;

    const kind: BreakKind = source === "20-20-20" ? "eye" : this.risk.kind === "long" ? "long" : this.risk.kind;
    const rec: RecRecord = {
      id: uid(),
      t: now,
      kind,
      source,
      state: this.risk.state,
      score: Math.round(this.risk.score),
      headline:
        source === "20-20-20"
          ? `You have been working for ${formatDur(this.sinceEyeBreakSec)}. 20-20-20 guideline: look at something about 20 feet (6 m) away for 20 seconds.`
          : this.risk.headline,
      reasons: source === "20-20-20" ? [`Continuous work: ${formatDur(this.sinceEyeBreakSec)} since the last break`] : this.risk.reasons,
      status: "pending",
    };
    this.recs = cap([...this.recs, rec], CAPS.recs);
    save(KEYS.recs, this.recs);
    this.activeRec = rec;
    this.lastRecAt = now;
    void this.alertUser(
      source === "20-20-20" ? "Eye break · 20-20-20" : "Break recommended",
      rec.headline,
      "bf-break",
      "warn",
      [
        { action: "start-break", title: "Start break" },
        { action: "postpone", title: `Postpone ${this.settings.postponeMin} min` },
      ],
      true
    );
    this.publish();
  }

  private resolveRec(status: RecStatus) {
    if (!this.activeRec) return;
    const id = this.activeRec.id;
    this.recs = this.recs.map((r) => (r.id === id ? { ...r, status } : r));
    save(KEYS.recs, this.recs);
    this.activeRec = null;
    this.publish();
  }

  acceptRec() {
    primeAudio();
    const rec = this.activeRec;
    if (!rec) return;
    this.resolveRec("accepted");
    this.startBreak(rec.kind, rec.source === "20-20-20" ? "eye-rule" : "adaptive");
  }

  postponeRec(minutes?: number) {
    if (!this.activeRec) return;
    const m = minutes ?? this.settings.postponeMin;
    this.postponedUntil = Date.now() + m * 60_000;
    this.resolveRec("postponed");
    this.pushToast({ title: `Postponed for ${m} min`, tone: "info" });
  }

  dismissRec() {
    if (!this.activeRec) return;
    this.postponedUntil = Date.now() + 20 * 60_000;
    this.resolveRec("dismissed");
  }

  // ------------------------------------------------------------------ session / pomodoro
  private restoreSession() {
    const s = load<SessionState | null>(KEYS.session, null);
    if (!s || s.phase === "idle") return;
    const now = Date.now();
    const elapsed = s.accumulatedMs + (s.lastResumeAt ? now - s.lastResumeAt : 0);
    const overdue = s.targetMs !== null && elapsed > s.targetMs + 60_000;
    const stale = !s.paused && s.lastResumeAt !== null && now - s.lastResumeAt > 12 * 3600_000;
    if (overdue || stale) return;
    this.session = s;
  }

  private persistSession() {
    save(KEYS.session, this.session);
  }

  private elapsedMs(now: number) {
    const s = this.session;
    return s.accumulatedMs + (s.lastResumeAt !== null ? now - s.lastResumeAt : 0);
  }

  private breakMs(kind: BreakKind) {
    if (kind === "eye") return EYE_BREAK_MS;
    if (kind === "long") return this.settings.longBreakMin * 60_000;
    return this.settings.shortBreakMin * 60_000;
  }

  sessionView(now: number): SessionView {
    const s = this.session;
    const elapsed = s.phase === "idle" ? 0 : this.elapsedMs(now);
    const remaining = s.targetMs !== null && s.phase !== "idle" ? Math.max(0, s.targetMs - elapsed) : null;
    return {
      phase: s.phase,
      paused: s.paused,
      running: s.phase !== "idle" && !s.paused,
      elapsedSec: Math.floor(elapsed / 1000),
      remainingSec: remaining !== null ? Math.ceil(remaining / 1000) : null,
      targetSec: s.targetMs !== null ? Math.round(s.targetMs / 1000) : null,
      progress: s.targetMs ? Math.min(1, elapsed / s.targetMs) : 0,
      breakKind: s.breakKind,
      breakSource: s.breakSource,
      cycle: s.cycle,
      startedAt: s.startedAt,
    };
  }

  startFocus() {
    primeAudio();
    const now = Date.now();
    if (this.session.phase === "focus") return;
    if (this.session.phase === "break") this.endBreak(false, now);
    this.session = {
      phase: "focus",
      paused: false,
      breakKind: null,
      breakSource: null,
      startedAt: now,
      accumulatedMs: 0,
      lastResumeAt: now,
      targetMs: this.settings.mode === "pomodoro" ? this.settings.focusMin * 60_000 : null,
      cycle: this.session.cycle,
    };
    this.persistSession();
    this.publish();
  }

  pauseSession() {
    const s = this.session;
    if (s.phase === "idle" || s.paused) return;
    const now = Date.now();
    this.session = { ...s, accumulatedMs: this.elapsedMs(now), lastResumeAt: null, paused: true };
    this.persistSession();
    this.publish();
  }

  resumeSession() {
    const s = this.session;
    if (s.phase === "idle" || !s.paused) return;
    this.session = { ...s, paused: false, lastResumeAt: Date.now() };
    this.persistSession();
    this.publish();
  }

  /** Discard the current focus/break without recording. */
  resetSession() {
    this.session = { ...idleSession(), cycle: this.session.cycle };
    this.persistSession();
    this.publish();
  }

  /** End the focus session now and record it. */
  finishFocus() {
    if (this.session.phase !== "focus") return;
    this.recordFocus(Date.now(), this.settings.mode === "flow");
    this.session = { ...idleSession(), cycle: this.session.cycle };
    this.persistSession();
    this.publish();
  }

  private recordFocus(now: number, completed: boolean) {
    const s = this.session;
    const elapsed = this.elapsedMs(now);
    if (elapsed < 60_000 && !completed) return;
    const rec: FocusSessionRecord = {
      id: uid(),
      startedAt: s.startedAt,
      endedAt: now,
      durationSec: Math.round(elapsed / 1000),
      plannedSec: s.targetMs !== null ? Math.round(s.targetMs / 1000) : null,
      completed,
      mode: s.targetMs !== null ? "pomodoro" : "flow",
    };
    this.sessions = cap([...this.sessions, rec], CAPS.sessions);
    save(KEYS.sessions, this.sessions);
  }

  startBreak(kind: BreakKind, source: BreakSource) {
    primeAudio();
    const now = Date.now();
    if (this.activeRec) this.resolveRec("accepted");
    let cycle = this.session.cycle;
    if (this.session.phase === "focus") this.recordFocus(now, false);
    else if (this.session.phase === "break") this.endBreak(false, now);
    if (kind === "long") cycle = 0;
    this.endStretch(now);
    this.workSec = 0;
    this.sinceEyeBreakSec = 0;
    this.lowBlinkSec = 0;
    this.awaySec = 0;
    this.session = {
      phase: "break",
      paused: false,
      breakKind: kind,
      breakSource: source,
      startedAt: now,
      accumulatedMs: 0,
      lastResumeAt: now,
      targetMs: this.breakMs(kind),
      cycle,
    };
    this.persistSession();
    this.publish();
  }

  /** End the break early (skip) and go back to idle. */
  skipBreak() {
    if (this.session.phase !== "break") return;
    this.endBreak(false, Date.now());
    this.persistSession();
    this.publish();
  }

  extendBreak(minutes: number) {
    const s = this.session;
    if (s.phase !== "break" || s.targetMs === null) return;
    this.session = { ...s, targetMs: s.targetMs + minutes * 60_000 };
    this.persistSession();
    this.publish();
  }

  private endBreak(completed: boolean, now: number) {
    const s = this.session;
    if (s.phase !== "break" || !s.breakKind) return;
    const elapsed = this.elapsedMs(now);
    if (elapsed >= 10_000) {
      const rec: BreakRecord = {
        id: uid(),
        startedAt: s.startedAt,
        durationSec: Math.round(elapsed / 1000),
        plannedSec: Math.round((s.targetMs ?? 0) / 1000),
        kind: s.breakKind,
        source: s.breakSource ?? "manual",
        completed,
      };
      this.breaks = cap([...this.breaks, rec], CAPS.breaks);
      save(KEYS.breaks, this.breaks);
    }
    this.session = { ...idleSession(), cycle: s.cycle };
    this.workSec = 0;
    this.sinceEyeBreakSec = 0;
    this.lowBlinkSec = 0;
  }

  private tickSession(now: number) {
    const s = this.session;
    if (s.phase === "idle" || s.paused || s.targetMs === null) return;
    if (this.elapsedMs(now) < s.targetMs) return;

    if (s.phase === "focus") {
      this.recordFocus(now, true);
      const cycle = s.cycle + 1;
      this.session = { ...idleSession(), cycle };
      const long = cycle >= this.settings.cyclesBeforeLong;
      if (this.settings.autoStartBreaks) {
        this.startBreak(long ? "long" : "short", "pomodoro");
        void this.alertUser(
          "Focus session complete",
          `${this.settings.focusMin} minutes done. ${long ? "Long" : "Short"} break started: step away from the screen.`,
          "bf-focus-done",
          "ok",
          undefined,
          false,
          "done"
        );
      } else {
        this.persistSession();
        void this.alertUser("Focus session complete", "Time for a break whenever you are ready.", "bf-focus-done", "ok", undefined, false, "done");
      }
    } else {
      const kind = s.breakKind;
      this.endBreak(true, now);
      void this.alertUser(
        kind === "eye" ? "Eye break complete" : "Break complete",
        "Ready to get back to it? Resume focus when you are.",
        "bf-break-done",
        "ok",
        [{ action: "resume-focus", title: "Resume focus" }],
        false,
        "done"
      );
      if (this.settings.autoResumeFocus) this.startFocus();
      else this.persistSession();
    }
    this.publish();
  }

  // ------------------------------------------------------------------ work stretches
  private endStretch(endMs: number) {
    if (this.stretchStart !== null && this.stretchActive >= 60) {
      const rec: StretchRecord = { start: this.stretchStart, end: endMs, durationSec: this.stretchActive };
      this.stretches = cap([...this.stretches, rec], CAPS.stretches);
      save(KEYS.stretches, this.stretches);
    }
    this.stretchStart = null;
    this.stretchActive = 0;
  }

  // ------------------------------------------------------------------ minute samples + baseline
  private minuteSample(now: number, ks: KeyStats | null) {
    const sensors = this.face.status === "running" || this.keys.listening;
    // persist daily keystroke counters
    if (this.keys.listening) save(KEYS.keystrokesDay, { day: this.dayKey, keys: this.keys.keystrokesToday, pauses: this.keys.pausesToday });
    if (!sensors) return;

    const { present } = this.windowStats();
    const cameraOn = this.face.status === "running";
    const d = this.postureDeltas();
    const working = this.lastActive && this.session.phase !== "break";
    const sample: MinuteSample = {
      t: Math.floor(now / 60000) * 60000,
      blinkRate: cameraOn && this.blinkRate !== null ? round1(this.blinkRate) : null,
      faceSec: Math.round(present / 1000),
      pitch: cameraOn && this.pose ? round1(this.pose.pitch) : null,
      yaw: cameraOn && this.pose ? round1(this.pose.yaw) : null,
      roll: cameraOn && this.pose ? round1(this.pose.roll) : null,
      postureDev: cameraOn && d ? round1(Math.max(Math.abs(d.dp), Math.abs(d.dy), Math.abs(d.dr))) : null,
      keyCpm: ks && this.keys.windowFocused ? ks.cpm : null,
      keyInterval: ks && ks.meanIntervalMs !== null ? Math.round(ks.meanIntervalMs) : null,
      risk: working ? Math.round(this.risk.score) : null,
      working,
    };
    this.samples = cap([...this.samples, sample], CAPS.samples);
    save(KEYS.samples, this.samples);

    // baseline learning: initial sessions always; afterwards only while state is Normal
    if (working) {
      const learn = (ready: boolean) => !ready || this.risk.state === "Normal";
      let b = this.baseline;
      if (sample.blinkRate !== null && sample.faceSec >= 30 && learn(blinkReady(b))) {
        b = updateBlinkBaseline(b, sample.blinkRate);
      }
      if (ks && sample.keyInterval !== null && ks.samples >= 30 && this.keys.windowFocused && learn(typingReady(b))) {
        b = updateTypingBaseline(b, sample.keyInterval);
      }
      if (b !== this.baseline) {
        this.baseline = b;
        save(KEYS.baseline, b);
      }
    }
  }

  // ------------------------------------------------------------------ monitoring controls
  async startCamera() {
    primeAudio();
    this.monitoringPaused = false;
    if (!this.settings.cameraEnabled) this.updateSettings({ cameraEnabled: true });
    await this.face.start();
  }

  stopCamera() {
    this.face.stop();
  }

  setCameraEnabled(on: boolean) {
    this.settings = { ...this.settings, cameraEnabled: on };
    save(KEYS.settings, this.settings);
    if (on) void this.startCamera();
    else this.face.stop();
    this.publish();
  }

  setKeyboardEnabled(on: boolean) {
    primeAudio();
    this.settings = { ...this.settings, keyboardEnabled: on };
    save(KEYS.settings, this.settings);
    if (on && !this.monitoringPaused) this.keys.start();
    else this.keys.stop();
    this.syncLock();
    this.publish();
  }

  /** Immediately stops camera + keyboard listeners without changing saved preferences. */
  pauseMonitoring() {
    this.monitoringPaused = true;
    this.face.stop();
    this.keys.stop();
    this.syncLock();
    this.publish();
  }

  resumeMonitoring() {
    primeAudio();
    this.monitoringPaused = false;
    if (this.settings.keyboardEnabled) this.keys.start();
    if (this.settings.cameraEnabled) void this.face.start();
    this.syncLock();
    this.publish();
  }

  /** Keep the page from being frozen while monitoring (Web Locks pages are exempt from freezing). */
  private syncLock() {
    const want = this.face.active || this.keys.listening;
    if (want && !this.lockWanted) {
      this.lockWanted = true;
      try {
        void navigator.locks
          ?.request("blinkflow-monitoring", () => {
            if (!this.lockWanted) return Promise.resolve();
            return new Promise<void>((res) => {
              this.lockRelease = res;
            });
          })
          .catch(() => undefined);
      } catch {
        /* unsupported */
      }
    } else if (!want && this.lockWanted) {
      this.lockWanted = false;
      this.lockRelease?.();
      this.lockRelease = null;
    }
  }

  // ------------------------------------------------------------------ settings / data
  updateSettings(patch: Partial<Settings>) {
    const prev = this.settings;
    this.settings = { ...prev, ...patch };
    save(KEYS.settings, this.settings);
    if (patch.blinkSensitivity) this.blink.setSensitivity(patch.blinkSensitivity);
    if (patch.keyboardEnabled !== undefined && patch.keyboardEnabled !== prev.keyboardEnabled) {
      if (patch.keyboardEnabled && !this.monitoringPaused) this.keys.start();
      else this.keys.stop();
      this.syncLock();
    }
    this.publish();
  }

  recalibrate() {
    this.baseline = emptyBaseline();
    this.autoPose = { p: [], y: [], r: [] };
    this.postureSustained = 0;
    this.lowBlinkSec = 0;
    save(KEYS.baseline, this.baseline);
    this.pushToast({ title: "Baseline reset", body: "BlinkFlow will learn a new personal baseline from your next sessions.", tone: "info" });
    this.publish();
  }

  resetData(keepSettings = true) {
    clearAllData(keepSettings);
    this.sessions = [];
    this.breaks = [];
    this.samples = [];
    this.recs = [];
    this.stretches = [];
    this.baseline = emptyBaseline();
    this.session = idleSession();
    this.activeRec = null;
    this.workSec = 0;
    this.sinceEyeBreakSec = 0;
    this.stretchStart = null;
    this.stretchActive = 0;
    this.postureSustained = 0;
    this.lowBlinkSec = 0;
    this.blinksSession = 0;
    this.autoPose = { p: [], y: [], r: [] };
    this.blinkTrace = [];
    this.poseTrace = [];
    this.postponedUntil = 0;
    this.keys.resetDaily(0, 0);
    if (!keepSettings) {
      this.settings = { ...DEFAULT_SETTINGS };
      this.face.stop();
      this.keys.stop();
    }
    this.risk = this.computeRisk(Date.now());
    this.pushToast({ title: "Data reset", body: "All locally stored BlinkFlow statistics were deleted.", tone: "ok" });
    this.publish();
  }

  // ------------------------------------------------------------------ notifications
  async requestNotifications() {
    primeAudio();
    const res = await requestNotificationPermission();
    this.notifPermission = res;
    if (res === "granted") {
      this.updateSettings({ notificationsEnabled: true });
      this.pushToast({ title: "Notifications enabled", body: "You will be notified when a break is recommended.", tone: "ok" });
      void showSystemNotification("BlinkFlow notifications enabled", "You will be notified when a break is recommended.", { tag: "bf-test" });
    } else if (res === "denied") {
      this.pushToast({ title: "Notifications blocked", body: "Using in-app notifications instead. You can re-enable them in your browser's site settings.", tone: "warn" });
    }
    this.publish();
  }

  async sendTestNotification() {
    primeAudio();
    this.notifPermission = notificationPermission();
    await this.alertUser("Break recommended (test)", "Your blinking frequency has decreased compared with your baseline, and you have maintained a sustained working session. Consider taking an eye break.", "bf-test", "info", [
      { action: "start-break", title: "Start break" },
      { action: "postpone", title: "Postpone" },
    ]);
  }

  private async alertUser(
    title: string,
    body: string,
    tag: string,
    tone: Toast["tone"],
    actions?: { action: string; title: string }[],
    requireInteraction = false,
    chime: "alert" | "done" = "alert"
  ) {
    this.pushToast({ title, body, tone });
    if (this.settings.soundEnabled) playChime(chime);
    this.notifPermission = notificationPermission();
    if (this.settings.notificationsEnabled && this.notifPermission === "granted") {
      await showSystemNotification(title, body, { tag, actions, requireInteraction });
    }
  }

  pushToast(t: Omit<Toast, "id" | "createdAt">) {
    this.toasts = [...this.toasts.slice(-4), { ...t, id: uid(), createdAt: Date.now() }];
    this.publish();
  }

  dismissToast(id: string) {
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.publish();
  }

  // ------------------------------------------------------------------ snapshot
  private buildSnapshot(): Snapshot {
    const now = Date.now();
    const ks = this.keys.listening ? this.keys.stats() : null;
    const bb = blinkBaseline(this.baseline);
    const win = this.windowStats();
    const d = this.postureDeltas();
    const dev = d ? Math.max(Math.abs(d.dp), Math.abs(d.dy), Math.abs(d.dr)) : 0;
    const thr = this.settings.postureThresholdDeg;
    const cameraOn = this.face.status === "running";
    const fresh = cameraOn && this.pose !== null && now - this.poseSeenAt < 3000;
    let pstatus: PostureStatus = "No data";
    if (fresh && d) {
      if (this.postureSustained >= this.settings.postureSustainMin * 60) pstatus = "Sustained";
      else if (dev >= thr) pstatus = "Deviated";
      else if (dev >= thr * 0.6) pstatus = "Drifting";
      else pstatus = "Aligned";
    }
    const slowdown =
      ks && ks.meanIntervalMs !== null && typingReady(this.baseline) && this.baseline.typing.meanInterval > 0
        ? ks.meanIntervalMs / this.baseline.typing.meanInterval - 1
        : null;

    return {
      ready: this.ready,
      now,
      settings: this.settings,
      baseline: this.baseline,
      monitoringPaused: this.monitoringPaused,
      camera: {
        status: this.face.status,
        error: this.face.error,
        fps: this.face.fps,
        trackFps: this.face.trackFps,
        resolution: this.face.resolution,
        mode: this.face.mode,
        delegate: this.face.delegate,
        faceDetected: cameraOn && now - this.faceLastSeenAt < 1500,
        stream: this.face.stream,
      },
      keyboard: {
        enabled: this.settings.keyboardEnabled,
        listening: this.keys.listening,
        windowFocused: this.keys.windowFocused,
        stats: ks,
        slowdown,
      },
      eyes: {
        rate: cameraOn ? this.blinkRate : null,
        blinksSession: this.blinksSession,
        blinksLastMin: win.blinks,
        faceSecWindow: Math.round(win.present / 1000),
        closure: this.lastClosure,
        lowBlinkSec: this.lowBlinkSec,
        longClosures: this.blink.longClosures,
        lastBlinkAgoSec: this.lastBlinkAt ? Math.round((now - this.lastBlinkAt) / 1000) : null,
        pulse: this.blinkPulse,
        baselineMean: bb.mean,
        baselinePersonal: bb.personalized,
        onThreshold: this.blink.onThreshold,
      },
      posture: {
        has: fresh,
        pitch: this.pose?.pitch ?? 0,
        yaw: this.pose?.yaw ?? 0,
        roll: this.pose?.roll ?? 0,
        dPitch: d?.dp ?? 0,
        dYaw: d?.dy ?? 0,
        dRoll: d?.dr ?? 0,
        deviation: dev,
        status: pstatus,
        sustainedSec: this.postureSustained,
        capturing: this.capture !== null,
        baselineSet: this.baseline.posture.set,
        thresholdDeg: thr,
      },
      work: {
        active: this.lastActive,
        workSec: this.workSec,
        sinceEyeBreakSec: this.sinceEyeBreakSec,
        awaySec: this.awaySec,
        sensors: cameraOn || this.keys.listening,
      },
      risk: this.risk,
      session: this.sessionView(now),
      activeRec: this.activeRec,
      postponedUntil: this.postponedUntil,
      data: { sessions: this.sessions, breaks: this.breaks, samples: this.samples, recs: this.recs, stretches: this.stretches },
      traces: this.traces,
      toasts: this.toasts,
      notifPermission: this.notifPermission,
    };
  }
}

function idleSession(): SessionState {
  return { phase: "idle", paused: false, breakKind: null, breakSource: null, startedAt: 0, accumulatedMs: 0, lastResumeAt: null, targetMs: null, cycle: 0 };
}

function round1(x: number) {
  return Math.round(x * 10) / 10;
}

let instance: Engine | null = null;
export function getEngine(): Engine {
  if (!instance) instance = new Engine();
  return instance;
}

export const RISK_ORDER: RiskState[] = ["Normal", "Attention Needed", "Possible Screen Fatigue", "Break Recommended"];
export { BASELINE_READY };
