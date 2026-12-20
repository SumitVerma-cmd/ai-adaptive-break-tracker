"use client";

import { useMemo } from "react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { bucketSeries } from "@/lib/stats";
import { LineSeries } from "@/components/charts";
import { CameraPreview, SignalScope } from "@/components/monitoring";
import { Bar, Metric, PageHeader, Panel, Row, Segmented, Tag, fmtMin, type Tone } from "@/components/ui";
import { calibrationProgress } from "@/lib/ai/baseline";

export default function EyesPage() {
  const s = useSnapshot();
  const engine = getEngine();
  const cameraOn = s.camera.status === "running";
  const e = s.eyes;
  const cal = calibrationProgress(s.baseline);
  const tone: Tone = !cameraOn || e.rate === null ? "off" : e.rate < e.baselineMean * 0.6 ? "bad" : e.rate < e.baselineMean * 0.8 ? "warn" : "ok";

  const live = useMemo(() => s.traces.blink.map((p) => ({ t: p.t, v: p.v !== null ? Math.round(p.v * 10) / 10 : null })), [s.traces.blink]);
  const minute = Math.floor(s.now / 60000);
  const history = useMemo(() => bucketSeries(s.data.samples, minute * 60000 - 6 * 3600_000, minute * 60000, (x) => x.blinkRate, 5 * 60_000), [s.data.samples, minute]);

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        index="03 / Eye monitoring"
        title="Eye Monitoring"
        sub="Blink detection runs on-device at the camera frame rate using MediaPipe Face Landmarker blendshapes fused with landmark eye-aspect-ratio. Blink-rate changes are indicators, not a diagnosis."
        right={<Tag tone={tone}>{cameraOn ? (e.rate === null ? "Warming up (15 s)" : "Tracking") : "Camera off"}</Tag>}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel title="Camera" index="01" className="xl:col-span-6">
          <CameraPreview height="h-80" />
        </Panel>

        <div className="grid grid-cols-1 gap-4 xl:col-span-6">
          <Panel title="Blink statistics" index="02">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Metric label="Rate · 60 s" value={e.rate !== null ? e.rate.toFixed(0) : "—"} unit="/min" tone={tone === "off" ? undefined : tone} />
              <Metric label="Last 60 s" value={cameraOn ? e.blinksLastMin : "—"} />
              <Metric label="Session total" value={e.blinksSession} />
              <Metric label="Last blink" value={e.lastBlinkAgoSec !== null && cameraOn ? `${e.lastBlinkAgoSec}s` : "—"} />
            </div>
            <div className="mt-4">
              <Row label={e.baselinePersonal ? "Personal baseline" : "Reference rate (not yet personal)"} value={`${e.baselineMean.toFixed(1)}/min`} />
              <Row label="Reduced-blink streak" value={e.lowBlinkSec > 0 ? fmtMin(e.lowBlinkSec) : "none"} tone={e.lowBlinkSec > 120 ? "warn" : undefined} />
              <Row label="Long eye closures (0.7–2.5 s)" value={e.longClosures} />
              <Row label="Face time in window" value={`${e.faceSecWindow}s / 60s`} />
              <Row label="Closure signal" value={cameraOn ? e.closure.toFixed(2) : "—"} />
            </div>
          </Panel>
          <Panel title="Detection" index="03">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm text-zinc-100">Blink sensitivity</div>
                <div className="mt-0.5 max-w-md text-xs text-zinc-400">
                  High catches soft, partial blinks (rise ≥ 0.07). Lower it if tiny eyelid flutters or camera noise are counted.
                </div>
              </div>
              <Segmented
                value={s.settings.blinkSensitivity}
                onChange={(v) => engine.updateSettings({ blinkSensitivity: v })}
                options={[{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }]}
              />
            </div>
          </Panel>
        </div>

        <Panel title="Eyelid closure signal · live" index="04" className="xl:col-span-12" right={<span className="label">trigger {e.onThreshold.toFixed(2)} above baseline · green = blink counted</span>}>
          <SignalScope height={140} />
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-zinc-400">
            <span><span className="num text-zinc-100">━</span> fused closure (blendshape + EAR)</span>
            <span><span className="num text-zinc-500">╌</span> adaptive open-eye baseline</span>
            <span><span className="num text-status-warn">╌</span> adaptive trigger threshold</span>
            <span><span className="num text-status-ok">┃</span> detected blink</span>
          </div>
        </Panel>

        <Panel title="Blink rate · last 10 min (live)" index="05" className="xl:col-span-6">
          <LineSeries data={live} unit="/min" refY={e.baselineMean} refLabel="baseline" color="#e4e4e7" domain={[0, "auto"]} emptyText="Start the camera. The rolling blink rate appears after ~15 s of face time." />
        </Panel>
        <Panel title="Blink rate · recorded, last 6 h" index="06" className="xl:col-span-6">
          <LineSeries data={history} unit="/min" refY={e.baselineMean} refLabel="baseline" color="#38bdf8" domain={[0, "auto"]} emptyText="Per-minute samples are recorded while the camera is on. History builds up as you work." />
        </Panel>

        <Panel title="Baseline calibration" index="07" className="xl:col-span-6">
          <Bar value={cal.blink} tone={cal.blink >= 1 ? "ok" : "info"} />
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            {cal.blink >= 1
              ? `Personal baseline learned: ${s.baseline.blink.mean.toFixed(1)} ± ${Math.sqrt(s.baseline.blink.variance).toFixed(1)} blinks/min.`
              : `Learning your normal blink rate from ${8 - s.baseline.blink.n} more minute(s) of working time with the camera on. Until then a generic 15/min reference is used.`}
          </p>
        </Panel>
        <Panel title="How it works · and its limits" index="08" className="xl:col-span-6">
          <ul className="space-y-1.5 text-xs leading-relaxed text-zinc-400">
            <li>— Each frame (~30 fps) is reduced to one closure value; a blink is a short relative rise above a slowly adapting baseline, so soft and partial blinks count, not only hard ones.</li>
            <li>— Accuracy depends on lighting, camera angle, glasses and frame rate. Turn your head more than ~40° and detection pauses.</li>
            <li>— Blink rate varies naturally with task, dry air and contact lenses. BlinkFlow only compares you with your own baseline.</li>
            <li>— Frames are processed in memory and discarded. Nothing is recorded or uploaded.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
