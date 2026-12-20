"use client";

import { useEffect, useRef } from "react";
import { Camera, CameraOff, PictureInPicture2, RefreshCw } from "lucide-react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { SCOPE_LEN } from "@/lib/engine";
import { Btn, Dot, Tag, type Tone } from "./ui";

const RIGHT_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const LEFT_EYE = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398];

export function cameraTone(status: string, face: boolean): Tone {
  return status === "running" ? (face ? "ok" : "warn") : status === "error" ? "bad" : status === "off" ? "off" : "info";
}

export function CameraControls() {
  const s = useSnapshot();
  const engine = getEngine();
  const st = s.camera.status;
  const busy = st === "loading-model" || st === "requesting-camera";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {st === "running" || busy ? (
        <Btn icon={<CameraOff size={13} />} onClick={() => engine.setCameraEnabled(false)}>
          Stop camera
        </Btn>
      ) : (
        <Btn variant="primary" icon={<Camera size={13} />} onClick={() => engine.setCameraEnabled(true)}>
          {st === "error" ? "Retry camera" : "Start camera"}
        </Btn>
      )}
    </div>
  );
}

/** Live camera preview with an eye-landmark overlay. The video is only shown locally. */
export function CameraPreview({ height = "h-64" }: { height?: string }) {
  const s = useSnapshot();
  const engine = getEngine();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stream = s.camera.stream;

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    if (stream) void v.play().catch(() => undefined);
  }, [stream]);

  useEffect(() => {
    const off = engine.onFrameData((f) => {
      const c = canvasRef.current;
      if (!c || document.hidden) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      if (c.width !== f.width || c.height !== f.height) {
        c.width = f.width;
        c.height = f.height;
      }
      ctx.clearRect(0, 0, c.width, c.height);
      if (!f.landmarks) return;
      const closed = engine.blink.state === "closed";
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = closed ? "#ef4444" : "#22c55e";
      for (const ring of [RIGHT_EYE, LEFT_EYE]) {
        ctx.beginPath();
        ring.forEach((i, k) => {
          const p = f.landmarks![i];
          if (k === 0) ctx.moveTo(p.x * c.width, p.y * c.height);
          else ctx.lineTo(p.x * c.width, p.y * c.height);
        });
        ctx.closePath();
        ctx.stroke();
      }
      ctx.fillStyle = "#e4e4e7";
      for (const i of [1, 152, 10, 234, 454]) {
        const p = f.landmarks[i];
        ctx.fillRect(p.x * c.width - 2, p.y * c.height - 2, 4, 4);
      }
    });
    return off;
  }, [engine]);

  const st = s.camera.status;
  const pip = typeof document !== "undefined" && document.pictureInPictureEnabled;

  return (
    <div>
      <div className={`relative w-full overflow-hidden border border-zinc-800 bg-zinc-950 ${height}`}>
        <div className="absolute inset-0 -scale-x-100" style={{ display: st === "running" ? "block" : "none" }}>
          <video ref={videoRef} muted playsInline autoPlay className="h-full w-full object-contain" />
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full object-contain" />
        </div>
        {st === "running" && !s.camera.faceDetected && (
          <div className="absolute bottom-0 left-0 right-0 border-t border-zinc-700 bg-zinc-950/90 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-status-warn">
            No face detected. Center your face in the frame with decent lighting.
          </div>
        )}
        {st !== "running" && (
          <div className="absolute inset-0 flex flex-col items-start justify-center gap-2 p-5">
            {st === "off" && (
              <>
                <div className="label !text-zinc-200">Camera off</div>
                <p className="max-w-sm text-xs leading-relaxed text-zinc-400">
                  Processing happens locally in your browser. No video is recorded, stored or uploaded. Start the camera to measure blinks and head posture.
                </p>
              </>
            )}
            {(st === "loading-model" || st === "requesting-camera") && (
              <>
                <div className="label flex items-center gap-2 !text-zinc-200">
                  <RefreshCw size={12} className="animate-spin" />
                  {st === "loading-model" ? "Loading face model…" : "Waiting for camera permission…"}
                </div>
                <p className="max-w-sm text-xs text-zinc-400">
                  {st === "loading-model" ? "Loading the MediaPipe Face Landmarker (≈4 MB, runs on-device)." : "Choose “Allow” in the browser prompt."}
                </p>
              </>
            )}
            {st === "error" && s.camera.error && (
              <>
                <div className="label flex items-center gap-2 !text-status-bad">
                  <Dot tone="bad" /> Camera error · {s.camera.error.code}
                </div>
                <p className="max-w-md text-xs leading-relaxed text-zinc-300">{s.camera.error.message}</p>
              </>
            )}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Tag tone={cameraTone(st, s.camera.faceDetected)}>{st === "running" ? (s.camera.faceDetected ? "Face tracked" : "No face") : st}</Tag>
          {st === "running" && (
            <>
              <Tag tone={s.camera.fps >= 25 ? "ok" : s.camera.fps >= 15 ? "warn" : "bad"}>
                <span className="num">{s.camera.fps}</span> fps processed
              </Tag>
              <Tag tone="off">{s.camera.delegate ?? "—"} · {s.camera.mode === "processor" ? "bg-safe stream" : "video poll"}</Tag>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {st === "running" && pip && (
            <Btn
              size="sm"
              icon={<PictureInPicture2 size={12} />}
              onClick={() => {
                const v = videoRef.current;
                if (!v) return;
                if (document.pictureInPictureElement) void document.exitPictureInPicture();
                else void v.requestPictureInPicture().catch(() => undefined);
              }}
            >
              Float preview
            </Btn>
          )}
          <CameraControls />
        </div>
      </div>
    </div>
  );
}

/** Oscilloscope of the fused eyelid-closure signal @ camera frame rate, with live thresholds and blink markers. */
export function SignalScope({ height = 120 }: { height?: number }) {
  const engine = getEngine();
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 33) return;
      last = now;
      const c = ref.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const W = c.width;
      const H = c.height;
      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, W, H);
      // 1px grid
      ctx.strokeStyle = "#27272a";
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const y = Math.round((H * i) / 4) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      const sc = engine.scope;
      if (sc.count < 2) return;
      const yOf = (v: number) => H - 2 - Math.min(1, Math.max(0, v)) * (H - 4);
      // baseline + trigger threshold
      const b = engine.blink.baseline;
      const thr = b + engine.blink.onThreshold;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "#52525b";
      ctx.beginPath();
      ctx.moveTo(0, yOf(b));
      ctx.lineTo(W, yOf(b));
      ctx.stroke();
      ctx.strokeStyle = "#fbbf24";
      ctx.beginPath();
      ctx.moveTo(0, yOf(thr));
      ctx.lineTo(W, yOf(thr));
      ctx.stroke();
      ctx.setLineDash([]);
      // trace
      const n = sc.count;
      const start = (sc.head - n + SCOPE_LEN) % SCOPE_LEN;
      ctx.strokeStyle = "#e4e4e7";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const idx = (start + i) % SCOPE_LEN;
        const x = (i / (SCOPE_LEN - 1)) * W + (W * (SCOPE_LEN - n)) / (SCOPE_LEN - 1);
        const y = yOf(sc.values[idx]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      // blink markers
      ctx.fillStyle = "#22c55e";
      for (let i = 0; i < n; i++) {
        const idx = (start + i) % SCOPE_LEN;
        if (sc.marks[idx]) {
          const x = (i / (SCOPE_LEN - 1)) * W + (W * (SCOPE_LEN - n)) / (SCOPE_LEN - 1);
          ctx.fillRect(Math.round(x) - 1, 0, 2, H);
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  return <canvas ref={ref} width={720} height={height} className="w-full border border-zinc-800" style={{ height }} aria-label="Eyelid closure signal" />;
}
