"use client";

import Link from "next/link";
import { Camera, Coffee, Eye, Keyboard } from "lucide-react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { dayRows, startOfDay, DAY_MS } from "@/lib/stats";
import { BarSeries } from "@/components/charts";
import { NotificationPrompt } from "@/components/NotificationPrompt";
import { TimerPanel } from "@/components/TimerPanel";
import { Bar, Btn, Dot, Empty, Metric, Panel, Row, Tag, fmtMin, fmtTime, riskTone, type Tone } from "@/components/ui";
import { calibrationProgress } from "@/lib/ai/baseline";
import { fmtClock } from "@/components/ui";

export default function DashboardPage() {
  const s = useSnapshot();
  const engine = getEngine();
  const now = s.now;
  const t0 = startOfDay(now);
  const hour = new Date(now).getHours();
  const greeting = hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const todays = s.data.sessions.filter((x) => x.startedAt >= t0);
  const runningFocus = s.session.phase === "focus" ? s.session.elapsedSec : 0;
  const focusSec = todays.reduce((a, x) => a + x.durationSec, 0) + runningFocus;
  const completed = todays.filter((x) => x.completed && x.mode === "pomodoro").length;
  const breaksToday = s.data.breaks.filter((b) => b.startedAt >= t0 && b.kind !== "away" && b.durationSec >= 10).length;
  const blinkSamples = s.data.samples.filter((x) => x.t >= t0 && x.working && x.blinkRate !== null);
  const avgBlink = blinkSamples.length ? blinkSamples.reduce((a, x) => a + (x.blinkRate ?? 0), 0) / blinkSamples.length : null;
  const week = dayRows(s.data.sessions, s.data.breaks, t0 - 6 * DAY_MS, t0).map((r) => ({ ...r, focusMin: r.day === t0 ? r.focusMin + Math.round(runningFocus / 60) : r.focusMin }));
  const recent = [...s.data.sessions].reverse().slice(0, 6);

  const cam = s.camera;
  const cameraOn = cam.status === "running";
  const keyOn = s.keyboard.listening;
  const ks = s.keyboard.stats;
  const risk = s.risk;
  const rTone = riskTone(risk.state);
  const cal = calibrationProgress(s.baseline);

  const blinkTone: Tone = !cameraOn || s.eyes.rate === null ? "off" : s.eyes.rate < s.eyes.baselineMean * 0.6 ? "bad" : s.eyes.rate < s.eyes.baselineMean * 0.8 ? "warn" : "ok";
  const postureTone: Tone = { "No data": "off", Aligned: "ok", Drifting: "info", Deviated: "warn", Sustained: "bad" }[s.posture.status] as Tone;
  const untilEye = Math.max(0, 20 * 60 - s.work.sinceEyeBreakSec);

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <div className="label">{s.ready ? new Date(now).toLocaleDateString([], { weekday: "long", year: "numeric", month: "long", day: "numeric" }) : "—"}</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-50">{s.ready ? greeting : "Dashboard"}.</h1>
          <p className="mt-1 text-sm text-zinc-400">
            {s.session.phase === "focus"
              ? `Focus session in progress, ${fmtClock(s.session.remainingSec ?? s.session.elapsedSec)} ${s.session.remainingSec !== null ? "remaining" : "elapsed"}.`
              : s.session.phase === "break"
                ? "You are on a break. Rest your eyes."
                : "No focus session running. Start one, or just let BlinkFlow watch your work rhythm."}
          </p>
        </div>
        <Tag tone={s.work.active ? "ok" : "off"}>{s.work.active ? "Work detected" : "Idle"}</Tag>
      </div>

      <NotificationPrompt />

      {!cameraOn && !keyOn && cam.status !== "loading-model" && cam.status !== "requesting-camera" && (
        <Panel title="Start monitoring" index="00" className="mb-6 border-zinc-600">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-2xl text-sm leading-relaxed text-zinc-300">
              Monitoring is optional and fully local. Enable the camera for blink and posture analysis, and/or keyboard timing for typing cadence (no
              characters are ever read). Both keep working when this tab is in the background (camera: Chrome/Edge recommended).
            </p>
            <div className="flex flex-wrap gap-2">
              <Btn variant="primary" icon={<Camera size={13} />} onClick={() => engine.setCameraEnabled(true)}>
                Enable camera
              </Btn>
              <Btn icon={<Keyboard size={13} />} onClick={() => engine.setKeyboardEnabled(true)}>
                Enable keyboard cadence
              </Btn>
            </div>
          </div>
          {cam.status === "error" && cam.error && <p className="mt-3 border-t border-zinc-800 pt-3 text-xs text-status-bad">Camera: {cam.error.message}</p>}
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-5">
          <TimerPanel />
        </div>

        <Panel title="Fatigue risk" index="02" className="xl:col-span-4" right={<Tag tone={rTone}>{risk.state}</Tag>}>
          <div className="flex items-end justify-between gap-4">
            <Metric label="Risk index" value={Math.round(risk.score)} unit="/100" size="xl" tone={rTone} />
            <div className="pb-1 text-right">
              <div className="label">Confidence</div>
              <div className="num text-sm uppercase text-zinc-200">{risk.confidence}</div>
            </div>
          </div>
          <div className="mt-4">
            <Bar value={risk.score / 100} tone={rTone} />
            <div className="num mt-1 flex justify-between text-[10px] text-zinc-500">
              <span>0</span>
              <span>{s.settings.attentionThreshold}</span>
              <span>{s.settings.fatigueThreshold}</span>
              <span>{s.settings.breakThreshold}</span>
              <span>100</span>
            </div>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-zinc-200">{risk.headline}</p>
          <div className="mt-3 border-t border-zinc-800 pt-2">
            {risk.components.map((c) => (
              <div key={c.key} className="flex h-6 items-center gap-3">
                <span className="w-24 shrink-0 text-xs text-zinc-400">{c.label}</span>
                <div className="flex-1">
                  <Bar value={c.available ? c.value : 0} tone={c.value >= 0.4 ? "warn" : "info"} segments={16} />
                </div>
                <span className="num w-10 text-right text-xs text-zinc-300">{c.available ? Math.round(c.value * 100) : "—"}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">Behavioural indicators only. Not a medical measurement.</p>
        </Panel>

        <Panel title="Live AI monitoring" index="03" className="xl:col-span-3">
          <Row label="Camera" value={<span className="flex items-center gap-2"><Dot tone={cameraOn ? "ok" : cam.status === "error" ? "bad" : "off"} />{cam.status}</span>} />
          <Row label="Face" value={cameraOn ? (cam.faceDetected ? "tracked" : "not found") : "—"} tone={cameraOn ? (cam.faceDetected ? "ok" : "warn") : undefined} />
          <Row label="Processing rate" value={cameraOn ? `${cam.fps} fps` : "—"} tone={cameraOn ? (cam.fps >= 25 ? "ok" : "warn") : undefined} />
          <Row label="Keyboard" value={<span className="flex items-center gap-2"><Dot tone={keyOn ? (s.keyboard.windowFocused ? "ok" : "warn") : "off"} />{keyOn ? (s.keyboard.windowFocused ? "listening" : "tab not focused") : "off"}</span>} />
          <Row label="Work tracked" value={fmtMin(s.work.workSec)} />
          <Row label="Blink baseline" value={s.eyes.baselinePersonal ? `${s.eyes.baselineMean.toFixed(0)}/min` : `${Math.round(cal.blink * 100)}% learned`} />
          <Row label="Typing baseline" value={`${Math.round(cal.typing * 100)}% learned`} />
          <Row label="Posture baseline" value={cal.posture ? "set" : cameraOn ? "learning…" : "not set"} />
          <div className="mt-3 flex gap-2">
            <Link href="/eyes" className="label inline-flex h-7 items-center border border-zinc-700 px-2 hover:bg-zinc-800">Eyes →</Link>
            <Link href="/insights" className="label inline-flex h-7 items-center border border-zinc-700 px-2 hover:bg-zinc-800">Insights →</Link>
          </div>
        </Panel>

        <Panel title="Blink frequency" index="04" className="xl:col-span-4" right={<Tag tone={blinkTone}>{cameraOn ? (s.eyes.rate === null ? "Warming up" : "Live") : "Camera off"}</Tag>}>
          <div className="flex items-end justify-between">
            <Metric label="Rate · trailing 60 s" value={s.eyes.rate !== null ? s.eyes.rate.toFixed(0) : "—"} unit="/min" tone={blinkTone === "off" ? undefined : blinkTone} />
            <Metric label="Total" value={s.eyes.blinksSession} size="md" />
          </div>
          <div className="mt-3">
            <Row label={s.eyes.baselinePersonal ? "Your baseline" : "Reference (not yet personal)"} value={`${s.eyes.baselineMean.toFixed(0)}/min`} />
            <Row label="Last blink" value={s.eyes.lastBlinkAgoSec !== null && cameraOn ? `${s.eyes.lastBlinkAgoSec}s ago` : "—"} />
            <Row label="Reduced-blink streak" value={s.eyes.lowBlinkSec > 0 ? fmtMin(s.eyes.lowBlinkSec) : "none"} tone={s.eyes.lowBlinkSec > 120 ? "warn" : undefined} />
          </div>
          {!cameraOn && <Btn className="mt-3" size="sm" icon={<Camera size={12} />} onClick={() => engine.setCameraEnabled(true)}>Start camera</Btn>}
        </Panel>

        <Panel title="Head posture" index="05" className="xl:col-span-4" right={<Tag tone={postureTone}>{s.posture.status}</Tag>}>
          <div className="grid grid-cols-3 gap-3">
            <Metric label="Pitch" value={s.posture.has ? s.posture.pitch.toFixed(0) : "—"} unit="°" size="md" />
            <Metric label="Yaw" value={s.posture.has ? s.posture.yaw.toFixed(0) : "—"} unit="°" size="md" />
            <Metric label="Roll" value={s.posture.has ? s.posture.roll.toFixed(0) : "—"} unit="°" size="md" />
          </div>
          <div className="mt-3">
            <Row label="Deviation from baseline" value={s.posture.has && s.posture.baselineSet ? `${s.posture.deviation.toFixed(0)}° / ${s.posture.thresholdDeg}°` : "—"} tone={postureTone === "off" ? undefined : postureTone} />
            <Row label="Sustained deviation" value={s.posture.sustainedSec > 0 ? fmtMin(s.posture.sustainedSec) : "none"} />
            <Row label="Forward tilt (pitch Δ)" value={s.posture.has && s.posture.baselineSet ? `${s.posture.dPitch >= 0 ? "+" : ""}${s.posture.dPitch.toFixed(0)}°` : "—"} />
          </div>
        </Panel>

        <Panel title="Keyboard cadence" index="06" className="xl:col-span-4" right={<Tag tone={keyOn ? (s.keyboard.windowFocused ? "ok" : "warn") : "off"}>{keyOn ? (s.keyboard.windowFocused ? "Listening" : "Tab unfocused") : "Off"}</Tag>}>
          <div className="flex items-end justify-between">
            <Metric label="Keystrokes · last 60 s" value={keyOn && s.keyboard.windowFocused ? (ks?.cpm ?? 0) : "—"} unit="/min" />
            <Metric label="Today" value={ks?.keystrokesToday ?? 0} size="md" />
          </div>
          <div className="mt-3">
            <Row label="Mean key interval" value={ks?.meanIntervalMs ? `${ks.meanIntervalMs.toFixed(0)} ms` : "—"} />
            <Row label="Rhythm change vs baseline" value={s.keyboard.slowdown !== null ? `${s.keyboard.slowdown >= 0 ? "+" : ""}${(s.keyboard.slowdown * 100).toFixed(0)}%` : "learning…"} tone={s.keyboard.slowdown !== null && s.keyboard.slowdown > 0.3 ? "warn" : undefined} />
            <Row label="Idle" value={ks?.idleSec !== null && ks?.idleSec !== undefined ? `${Math.round(ks.idleSec)}s` : "—"} />
            <Row label="Natural pauses today" value={ks?.pausesToday ?? 0} />
          </div>
          {!keyOn && <Btn className="mt-3" size="sm" icon={<Keyboard size={12} />} onClick={() => engine.setKeyboardEnabled(true)}>Enable keyboard cadence</Btn>}
          {keyOn && <p className="mt-2 text-[11px] text-zinc-500">Timing only. Characters are never read or stored.</p>}
        </Panel>

        <Panel title="Adaptive break" index="07" className="xl:col-span-5">
          {s.activeRec ? (
            <div>
              <Tag tone="warn">Recommendation pending</Tag>
              <p className="mt-3 text-sm leading-relaxed text-zinc-200">{s.activeRec.headline}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn variant="primary" icon={<Coffee size={13} />} onClick={() => engine.acceptRec()}>Start break</Btn>
                <Btn onClick={() => engine.postponeRec()}>Postpone {s.settings.postponeMin} min</Btn>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2"><Dot tone={s.postponedUntil > now ? "warn" : "ok"} /><span className="text-sm text-zinc-200">{s.postponedUntil > now ? `Postponed until ${fmtTime(s.postponedUntil)}` : s.work.active ? "No break needed right now" : "Waiting for activity"}</span></div>
              <div className="mt-3">
                <Row label="Continuous work" value={fmtMin(s.work.workSec)} />
                <Row label="Next 20-20-20 eye break" value={s.settings.eyeRuleEnabled && s.work.active ? `in ${fmtClock(untilEye)}` : s.settings.eyeRuleEnabled ? "paused (idle)" : "disabled"} />
                <Row label="Break trigger" value={`risk ≥ ${s.settings.breakThreshold} + 2 indicators`} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn size="sm" icon={<Eye size={12} />} onClick={() => engine.startBreak("eye", "manual")}>Eye break now</Btn>
                <Btn size="sm" icon={<Coffee size={12} />} onClick={() => engine.startBreak("short", "manual")}>Short break now</Btn>
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Today" index="08" className="xl:col-span-7">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Metric label="Focus time" value={fmtMin(focusSec)} size="md" />
            <Metric label="Sessions" value={todays.length} size="md" />
            <Metric label="Pomodoros" value={completed} size="md" />
            <Metric label="Breaks" value={breaksToday} size="md" />
            <Metric label="Avg blink" value={avgBlink !== null ? avgBlink.toFixed(0) : "—"} unit="/min" size="md" />
            <Metric label="Keystrokes" value={ks?.keystrokesToday ?? 0} size="md" />
          </div>
        </Panel>

        <Panel title="Weekly focus (min/day)" index="09" className="xl:col-span-7">
          <BarSeries data={week} xKey="label" yKey="focusMin" unit="min" emptyText="Complete a focus session to see your weekly focus time here." />
        </Panel>

        <Panel title="Recent sessions" index="10" className="xl:col-span-5" bodyClass="!p-0">
          {recent.length === 0 ? (
            <div className="p-3"><Empty title="No sessions yet">Start a focus session. Completed and interrupted sessions are listed here.</Empty></div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="label border-b border-zinc-800 text-left"><th className="px-3 py-2 font-normal">Start</th><th className="px-3 py-2 font-normal">Length</th><th className="px-3 py-2 font-normal">Plan</th><th className="px-3 py-2 font-normal">Result</th></tr>
              </thead>
              <tbody className="num">
                {recent.map((r) => (
                  <tr key={r.id} className="border-b border-zinc-800 last:border-b-0">
                    <td className="px-3 py-2 text-zinc-300">{new Date(r.startedAt).toLocaleDateString([], { month: "short", day: "numeric" })} {fmtTime(r.startedAt)}</td>
                    <td className="px-3 py-2 text-zinc-100">{fmtMin(r.durationSec)}</td>
                    <td className="px-3 py-2 text-zinc-400">{r.plannedSec ? fmtMin(r.plannedSec) : "flow"}</td>
                    <td className="px-3 py-2"><span className="inline-flex items-center gap-2"><Dot tone={r.completed ? "ok" : "warn"} />{r.completed ? "done" : "early"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}
