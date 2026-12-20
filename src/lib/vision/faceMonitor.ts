// Camera + MediaPipe Face Landmarker pipeline. Everything runs locally in the browser;
// frames are never stored or uploaded.
//
// Frame delivery:
//  - Chromium (Chrome/Edge on Windows 11): MediaStreamTrackProcessor delivers every camera frame
//    (~30 fps) as an event stream, which keeps working while the tab is in the background
//    (requestAnimationFrame / video callbacks do not).
//  - Other browsers: a Web Worker ticker polls the <video> element at ~30 Hz.

import type { FaceLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";
import { createTicker, type Ticker } from "../clock";
import { matrixToPose, landmarkPitchProxy, PitchSignGuard, type Pose } from "./headPose";

export type CameraStatus = "off" | "loading-model" | "requesting-camera" | "running" | "error";
export type CameraErrorCode =
  | "permission-denied"
  | "no-camera"
  | "camera-busy"
  | "unsupported"
  | "insecure-context"
  | "model-load-failed"
  | "unknown";

export interface CameraError {
  code: CameraErrorCode;
  message: string;
}

export interface FrameData {
  t: number; // performance.now() ms
  face: boolean;
  blinkBlend: number;
  lookDown: number;
  ear: number;
  pose: Pose | null;
  landmarks: NormalizedLandmark[] | null;
  width: number;
  height: number;
}

interface Callbacks {
  onFrame: (f: FrameData) => void;
  onChange: () => void;
}

// --- minimal typings for the Insertable Streams API (not in lib.dom) ---
interface TrackProcessor {
  readable: ReadableStream<VideoFrame>;
}
declare const MediaStreamTrackProcessor:
  | (new (init: { track: MediaStreamTrack; maxBufferSize?: number }) => TrackProcessor)
  | undefined;

const MODEL_URLS = [
  "/models/face_landmarker.task",
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
];
const WASM_URLS = [
  "/mediapipe/wasm",
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm",
];

// Eye landmark indices (MediaPipe 478-point mesh)
const R_EYE = [33, 160, 158, 133, 153, 144]; // p1..p6 (subject's right)
const L_EYE = [362, 385, 387, 263, 373, 380]; // p1..p6 (subject's left)

export class FaceMonitor {
  status: CameraStatus = "off";
  error: CameraError | null = null;
  fps = 0;
  mode: "processor" | "video" | null = null;
  stream: MediaStream | null = null;
  trackFps: number | null = null;
  resolution: string | null = null;
  delegate: "GPU" | "CPU" | null = null;

  private landmarker: FaceLandmarker | null = null;
  private landmarkerPromise: Promise<FaceLandmarker> | null = null;
  private runId = 0;
  private video: HTMLVideoElement | null = null;
  private ticker: Ticker | null = null;
  private lastTs = 0;
  private frames = 0;
  private fpsStart = 0;
  private errors = 0;
  private idx: Record<string, number> | null = null;
  private pitchGuard = new PitchSignGuard();

  constructor(private cb: Callbacks) {}

  get active() {
    return this.status === "running" || this.status === "loading-model" || this.status === "requesting-camera";
  }

  private set(status: CameraStatus, error: CameraError | null = null) {
    this.status = status;
    this.error = error;
    this.cb.onChange();
  }

  async start(): Promise<void> {
    if (this.active) return; // prevents duplicate monitoring loops
    const id = ++this.runId;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const insecure = typeof window !== "undefined" && !window.isSecureContext;
      this.set("error", {
        code: insecure ? "insecure-context" : "unsupported",
        message: insecure
          ? "Camera access needs a secure context (https:// or http://localhost)."
          : "This browser does not support camera access (getUserMedia).",
      });
      return;
    }

    this.set("loading-model");
    let lm: FaceLandmarker;
    try {
      lm = await this.getLandmarker();
    } catch (e) {
      if (id !== this.runId) return;
      this.set("error", {
        code: "model-load-failed",
        message: `Could not load the MediaPipe face model (${e instanceof Error ? e.message : "unknown error"}). Check that /models/face_landmarker.task is reachable or that you are online.`,
      });
      return;
    }
    if (id !== this.runId) return;

    this.set("requesting-camera");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: "user" },
        audio: false,
      });
    } catch (e) {
      if (id !== this.runId) return;
      this.set("error", mapCameraError(e));
      return;
    }
    if (id !== this.runId) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    const track = stream.getVideoTracks()[0];
    try {
      await track.applyConstraints({ frameRate: { ideal: 30 } });
    } catch {
      /* optional */
    }
    const s = track.getSettings();
    this.trackFps = s.frameRate ?? null;
    this.resolution = s.width && s.height ? `${s.width}×${s.height}` : null;
    track.addEventListener("ended", () => {
      if (id === this.runId) {
        this.stop();
        this.set("error", { code: "no-camera", message: "The camera was disconnected or stopped by the system." });
      }
    });

    this.stream = stream;
    this.frames = 0;
    this.fpsStart = performance.now();
    this.errors = 0;
    this.lastTs = 0;
    this.fps = 0;
    this.set("running");

    if (typeof MediaStreamTrackProcessor !== "undefined") {
      this.mode = "processor";
      void this.runProcessor(id, track, lm);
    } else {
      this.mode = "video";
      this.runVideo(id, stream);
    }
    this.cb.onChange();
  }

  stop() {
    this.runId++;
    this.ticker?.stop();
    this.ticker = null;
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mode = null;
    this.fps = 0;
    this.status = "off";
    this.error = null;
    this.cb.onChange();
  }

  dispose() {
    this.stop();
    this.landmarker?.close();
    this.landmarker = null;
    this.landmarkerPromise = null;
  }

  // ---------- model ----------
  private getLandmarker(): Promise<FaceLandmarker> {
    if (this.landmarker) return Promise.resolve(this.landmarker);
    if (!this.landmarkerPromise) {
      this.landmarkerPromise = this.createLandmarker("GPU").catch(() => this.createLandmarker("CPU"));
      this.landmarkerPromise.catch(() => {
        this.landmarkerPromise = null;
      });
    }
    return this.landmarkerPromise;
  }

  private async createLandmarker(delegate: "GPU" | "CPU"): Promise<FaceLandmarker> {
    const vision = await import("@mediapipe/tasks-vision");
    let fileset: Awaited<ReturnType<typeof vision.FilesetResolver.forVisionTasks>> | null = null;
    let lastErr: unknown = null;
    for (const w of WASM_URLS) {
      try {
        fileset = await vision.FilesetResolver.forVisionTasks(w);
        // probe: try creating with each model url
        for (const m of MODEL_URLS) {
          try {
            const lm = await vision.FaceLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: m, delegate },
              runningMode: "VIDEO",
              numFaces: 1,
              outputFaceBlendshapes: true,
              outputFacialTransformationMatrixes: true,
              minFaceDetectionConfidence: 0.5,
              minFacePresenceConfidence: 0.5,
              minTrackingConfidence: 0.5,
            });
            this.landmarker = lm;
            this.delegate = delegate;
            return lm;
          } catch (e) {
            lastErr = e;
          }
        }
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("model unavailable");
  }

  // ---------- frame loops ----------
  private async runProcessor(id: number, track: MediaStreamTrack, lm: FaceLandmarker) {
    const Proc = MediaStreamTrackProcessor!;
    const reader = new Proc({ track, maxBufferSize: 2 }).readable.getReader();
    try {
      while (id === this.runId) {
        const { value: frame, done } = await reader.read();
        if (done) break;
        if (!frame) continue;
        try {
          if (id !== this.runId) break;
          this.process(lm, frame, frame.displayWidth, frame.displayHeight);
        } finally {
          frame.close();
        }
      }
    } catch {
      /* stream ended */
    } finally {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
    }
  }

  private runVideo(id: number, stream: MediaStream) {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    this.video = video;
    void video.play().catch(() => undefined);
    let lastTime = -1;
    this.ticker = createTicker(1000 / 30, () => {
      if (id !== this.runId || !this.landmarker) return;
      if (video.readyState < 2 || video.currentTime === lastTime) return;
      lastTime = video.currentTime;
      this.process(this.landmarker, video, video.videoWidth, video.videoHeight);
    });
  }

  private process(lm: FaceLandmarker, src: VideoFrame | HTMLVideoElement, w: number, h: number) {
    const now = performance.now();
    const ts = Math.max(this.lastTs + 1, Math.round(now));
    this.lastTs = ts;
    let res;
    try {
      res = lm.detectForVideo(src, ts);
    } catch {
      if (++this.errors > 20 && this.delegate === "GPU") this.fallbackToCpu();
      return;
    }

    this.frames++;
    if (now - this.fpsStart >= 1000) {
      this.fps = Math.round((this.frames * 1000) / (now - this.fpsStart));
      this.frames = 0;
      this.fpsStart = now;
    }

    if (!res.faceLandmarks.length) {
      this.cb.onFrame({ t: now, face: false, blinkBlend: 0, lookDown: 0, ear: 0, pose: null, landmarks: null, width: w, height: h });
      return;
    }

    const pts = res.faceLandmarks[0];
    const cats = res.faceBlendshapes?.[0]?.categories;
    let blinkBlend = 0;
    let lookDown = 0;
    if (cats) {
      if (!this.idx) {
        this.idx = {};
        cats.forEach((c, i) => {
          this.idx![c.categoryName] = i;
        });
      }
      const g = (n: string) => (this.idx![n] !== undefined ? cats[this.idx![n]].score : 0);
      blinkBlend = (g("eyeBlinkLeft") + g("eyeBlinkRight")) / 2;
      lookDown = (g("eyeLookDownLeft") + g("eyeLookDownRight")) / 2;
    }

    const ear = (eyeAspect(pts, R_EYE, w, h) + eyeAspect(pts, L_EYE, w, h)) / 2;

    let pose: Pose | null = null;
    const m = res.facialTransformationMatrixes?.[0];
    if (m && m.data.length >= 16) {
      pose = matrixToPose(m.data);
      this.pitchGuard.push(pose.pitch, landmarkPitchProxy(pts));
      pose.pitch *= this.pitchGuard.sign;
    }

    this.cb.onFrame({ t: now, face: true, blinkBlend, lookDown, ear, pose, landmarks: pts, width: w, height: h });
  }

  private fallbackToCpu() {
    this.errors = 0;
    this.delegate = "CPU";
    this.landmarker?.close();
    this.landmarker = null;
    this.landmarkerPromise = null;
    const id = this.runId;
    void this.createLandmarker("CPU").then((lm) => {
      if (id !== this.runId) return;
      // restart the loop with the new landmarker
      this.ticker?.stop();
      this.ticker = null;
      const track = this.stream?.getVideoTracks()[0];
      if (track && this.mode === "processor") void this.runProcessor(id, track, lm);
    });
  }
}

function eyeAspect(p: NormalizedLandmark[], idx: number[], w: number, h: number): number {
  const d = (a: number, b: number) => Math.hypot((p[a].x - p[b].x) * w, (p[a].y - p[b].y) * h);
  const horiz = d(idx[0], idx[3]);
  if (horiz < 1e-6) return 0;
  return (d(idx[1], idx[5]) + d(idx[2], idx[4])) / (2 * horiz);
}

function mapCameraError(e: unknown): CameraError {
  const name = e instanceof DOMException ? e.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return {
        code: "permission-denied",
        message: "Camera permission was denied. Allow camera access in the browser's site settings (lock icon in the address bar) and try again.",
      };
    case "NotFoundError":
    case "OverconstrainedError":
      return { code: "no-camera", message: "No camera was found on this device." };
    case "NotReadableError":
    case "AbortError":
      return {
        code: "camera-busy",
        message: "The camera is in use by another application (Teams, Zoom, Camera app…). Close it and retry.",
      };
    default:
      return { code: "unknown", message: e instanceof Error ? e.message : "Unknown camera error." };
  }
}
