"use client";

import { useMemo } from "react";
import { Crosshair } from "lucide-react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { bucketFor, bucketSeries } from "@/lib/stats";
import { LineSeries } from "@/components/charts";
import { CameraPreview } from "@/components/monitoring";
import { Btn, Metric, NumberField, PageHeader, Panel, Row, SettingRow, Tag, fmtMin, type Tone } from "@/components/ui";

export default function PosturePage() {
  const s = useSnapshot();
  const engine = getEngine();
  const p = s.posture;
  const cameraOn = s.camera.status === "running";
  const tone = ({ "No data": "off", Aligned: "ok", Drifting: "info", Deviated: "warn", Sustained: "bad" } as Record<string, Tone>)[p.status];

  const live = useMemo(() => s.traces.pose.map((x) => ({ t: x.t, v: x.d !== null ? Math.round(x.d * 10) / 10 : null })), [s.traces.pose]);
  const minute = Math.floor(s.now / 60000);
  const history = useMemo(() => {
    const to = minute * 60000;
    const from = to - 24 * 3600_000;
    return bucketSeries(s.data.samples, from, to, (x) => x.postureDev, bucketFor(from, to));
  }, [s.data.samples, minute]);

  const sig = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}°`;

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        index="04 / Posture analysis"
        title="Posture Analysis"
        sub="3D head pose (pitch, yaw, roll) is estimated from the MediaPipe facial transformation matrix and compared with your own upright baseline. Brief movements are ignored; only sustained deviations raise a warning."
        right={<Tag tone={tone}>{p.status}</Tag>}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel title="Camera" index="01" className="xl:col-span-6">
          <CameraPreview height="h-72" />
        </Panel>

        <div className="grid grid-cols-1 gap-4 xl:col-span-6">
          <Panel title="Head pose" index="02">
            <div className="grid grid-cols-3 gap-4">
              <Metric label="Pitch (down +)" value={p.has ? p.pitch.toFixed(1) : "—"} unit="°" size="lg" />
              <Metric label="Yaw" value={p.has ? p.yaw.toFixed(1) : "—"} unit="°" size="lg" />
              <Metric label="Roll" value={p.has ? p.roll.toFixed(1) : "—"} unit="°" size="lg" />
            </div>
            <div className="mt-4">
              <Row label="Baseline (pitch / yaw / roll)" value={p.baselineSet ? `${s.baseline.posture.pitch.toFixed(1)}° / ${s.baseline.posture.yaw.toFixed(1)}° / ${s.baseline.posture.roll.toFixed(1)}°` : cameraOn ? "learning from first 45 s…" : "not set"} />
              <Row label="Δ pitch · Δ yaw · Δ roll" value={p.has && p.baselineSet ? `${sig(p.dPitch)} · ${sig(p.dYaw)} · ${sig(p.dRoll)}` : "—"} />
              <Row label="Deviation vs threshold" value={p.has && p.baselineSet ? `${p.deviation.toFixed(1)}° / ${p.thresholdDeg}°` : "—"} tone={tone === "off" ? undefined : tone} />
              <Row label="Sustained deviation" value={p.sustainedSec > 0 ? `${fmtMin(p.sustainedSec)} / ${s.settings.postureSustainMin}m` : "none"} tone={p.sustainedSec > 0 ? "warn" : undefined} />
              <Row label="Baseline source" value={p.baselineSet ? (s.baseline.posture.manual ? "manual capture" : "automatic (first session)") : "—"} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Btn variant="primary" icon={<Crosshair size={13} />} disabled={!cameraOn || p.capturing} onClick={() => engine.startPostureCapture(4)}>
                {p.capturing ? "Hold still…" : "Set baseline now"}
              </Btn>
              <span className="text-xs text-zinc-400">Sit upright, look at your screen naturally, then capture (4 s).</span>
            </div>
          </Panel>

          <Panel title="Thresholds" index="03">
            <SettingRow title="Deviation threshold" hint="Degrees away from your baseline (any axis) that count as a deviation.">
              <NumberField label="Posture threshold" value={s.settings.postureThresholdDeg} min={5} max={45} unit="deg" onChange={(v) => engine.updateSettings({ postureThresholdDeg: v })} />
            </SettingRow>
            <SettingRow title="Sustained for" hint="A warning is only raised after the deviation persists this long. Short movements decay quickly.">
              <NumberField label="Sustain minutes" value={s.settings.postureSustainMin} min={1} max={30} unit="min" onChange={(v) => engine.updateSettings({ postureSustainMin: v })} />
            </SettingRow>
          </Panel>
        </div>

        <Panel title="Pitch Δ vs baseline · last 10 min (live)" index="04" className="xl:col-span-6">
          <LineSeries data={live} unit="°" color="#e4e4e7" refY={s.settings.postureThresholdDeg} refLabel="threshold" emptyText="Start the camera and set a posture baseline to see the live trend." />
        </Panel>
        <Panel title="Posture deviation · recorded, last 24 h" index="05" className="xl:col-span-6">
          <LineSeries data={history} unit="°" color="#fbbf24" timeFormat="datetime" refY={s.settings.postureThresholdDeg} refLabel="threshold" emptyText="Per-minute deviation samples are recorded while the camera is on." />
        </Panel>
      </div>
    </div>
  );
}
