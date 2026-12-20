"use client";

import { getEngine, useSnapshot } from "@/lib/useEngine";
import { startOfDay } from "@/lib/stats";
import { TimerPanel } from "@/components/TimerPanel";
import { Dot, Empty, Metric, NumberField, PageHeader, Panel, Row, Segmented, SettingRow, Toggle, fmtMin, fmtTime, fmtClock } from "@/components/ui";

export default function FocusPage() {
  const s = useSnapshot();
  const engine = getEngine();
  const set = s.settings;
  const t0 = startOfDay(s.now);
  const today = s.data.sessions.filter((x) => x.startedAt >= t0);
  const running = s.session.phase === "focus" ? s.session.elapsedSec : 0;
  const focusSec = today.reduce((a, x) => a + x.durationSec, 0) + running;
  const breaks = s.data.breaks.filter((b) => b.startedAt >= t0 && b.kind !== "away" && b.durationSec >= 10);
  const untilEye = Math.max(0, 20 * 60 - s.work.sinceEyeBreakSec);

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        index="02 / Focus session"
        title="Focus Session"
        sub="Use a classic Pomodoro schedule or free-flow focus. Adaptive break recommendations from the AI engine work in both modes."
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-6">
          <TimerPanel large />
        </div>

        <Panel title="Timer settings" index="02" className="xl:col-span-6">
          <SettingRow title="Mode" hint="Pomodoro counts down fixed intervals. Flow counts up with no fixed end; BlinkFlow recommends breaks from your indicators.">
            <Segmented value={set.mode} onChange={(v) => engine.updateSettings({ mode: v })} options={[{ value: "pomodoro", label: "Pomodoro" }, { value: "flow", label: "Flow" }]} />
          </SettingRow>
          <SettingRow title="Focus duration">
            <NumberField label="Focus duration" value={set.focusMin} min={1} max={180} unit="min" onChange={(v) => engine.updateSettings({ focusMin: v })} />
          </SettingRow>
          <SettingRow title="Short break">
            <NumberField label="Short break" value={set.shortBreakMin} min={1} max={60} unit="min" onChange={(v) => engine.updateSettings({ shortBreakMin: v })} />
          </SettingRow>
          <SettingRow title="Long break">
            <NumberField label="Long break" value={set.longBreakMin} min={1} max={90} unit="min" onChange={(v) => engine.updateSettings({ longBreakMin: v })} />
          </SettingRow>
          <SettingRow title="Cycles before long break">
            <NumberField label="Cycles" value={set.cyclesBeforeLong} min={2} max={8} unit="×" onChange={(v) => engine.updateSettings({ cyclesBeforeLong: v })} />
          </SettingRow>
          <SettingRow title="Auto-start breaks" hint="Start the break automatically when a focus session completes.">
            <Toggle label="Auto-start breaks" checked={set.autoStartBreaks} onChange={(v) => engine.updateSettings({ autoStartBreaks: v })} />
          </SettingRow>
          <SettingRow title="Auto-resume focus" hint="Start the next focus session when a break completes.">
            <Toggle label="Auto-resume focus" checked={set.autoResumeFocus} onChange={(v) => engine.updateSettings({ autoResumeFocus: v })} />
          </SettingRow>
          <p className="mt-2 text-[11px] text-zinc-500">Changes apply to the next session you start. A running session keeps its length.</p>
        </Panel>

        <Panel title="Today" index="03" className="xl:col-span-4">
          <div className="grid grid-cols-2 gap-4">
            <Metric label="Focus time" value={fmtMin(focusSec)} size="md" />
            <Metric label="Sessions" value={today.length + (running ? 1 : 0)} size="md" />
            <Metric label="Completed Pomodoros" value={today.filter((x) => x.completed && x.mode === "pomodoro").length} size="md" />
            <Metric label="Breaks taken" value={breaks.length} size="md" />
          </div>
        </Panel>

        <Panel title="20-20-20 guideline" index="04" className="xl:col-span-4">
          <p className="text-sm leading-relaxed text-zinc-300">Every 20 minutes, look at something about 20 feet (6 m) away for 20 seconds.</p>
          <div className="mt-3">
            <Row label="Reminder" value={set.eyeRuleEnabled ? "enabled" : "disabled"} />
            <Row label="Next reminder in" value={set.eyeRuleEnabled && s.work.active ? fmtClock(untilEye) : "—"} />
            <Row label="Continuous work" value={fmtMin(s.work.workSec)} />
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-xs text-zinc-400">Remind me</span>
            <Toggle label="Enable 20-20-20 reminders" checked={set.eyeRuleEnabled} onChange={(v) => engine.updateSettings({ eyeRuleEnabled: v })} />
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">Reminders wait for a natural pause in typing (up to 90 s) and never fire during a break.</p>
        </Panel>

        <Panel title="Session log · today" index="05" className="xl:col-span-4" bodyClass="max-h-72 overflow-y-auto !p-0">
          {today.length === 0 && breaks.length === 0 ? (
            <div className="p-3"><Empty title="Nothing logged yet">Finished focus sessions and breaks appear here.</Empty></div>
          ) : (
            <ul className="num text-xs">
              {[
                ...today.map((x) => ({ t: x.startedAt, kind: "FOCUS", dur: x.durationSec, ok: x.completed })),
                ...breaks.map((x) => ({ t: x.startedAt, kind: `BREAK·${x.kind.toUpperCase()}`, dur: x.durationSec, ok: x.completed })),
              ]
                .sort((a, b) => b.t - a.t)
                .map((e, i) => (
                  <li key={i} className="flex items-center justify-between border-b border-zinc-800 px-3 py-2 last:border-b-0">
                    <span className="text-zinc-400">{fmtTime(e.t)}</span>
                    <span className="text-zinc-200">{e.kind}</span>
                    <span className="text-zinc-100">{e.dur < 120 ? `${e.dur}s` : fmtMin(e.dur)}</span>
                    <Dot tone={e.ok ? "ok" : "warn"} />
                  </li>
                ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
