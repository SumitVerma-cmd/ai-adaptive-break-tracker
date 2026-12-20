"use client";

import { useState } from "react";
import { Bell, RefreshCw, Trash2 } from "lucide-react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { NotificationPrompt } from "@/components/NotificationPrompt";
import { Btn, NumberField, PageHeader, Panel, Segmented, SettingRow, Tag, Toggle, type Tone } from "@/components/ui";

export default function SettingsPage() {
  const s = useSnapshot();
  const engine = getEngine();
  const set = s.settings;
  const [confirm, setConfirm] = useState(false);
  const permTone: Tone = s.notifPermission === "granted" ? "ok" : s.notifPermission === "denied" ? "bad" : "off";

  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader index="07 / Settings" title="Settings" sub="All preferences are stored locally in this browser. Monitoring is always optional and you stay in control of the camera and keyboard monitor." />
      <NotificationPrompt />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Monitoring" index="01">
          <SettingRow title="Camera (blink + posture)" hint="Starts the webcam and on-device face analysis. Turning it off stops the camera stream immediately.">
            <Toggle label="Camera" checked={set.cameraEnabled && s.camera.status !== "off" && s.camera.status !== "error"} onChange={(v) => engine.setCameraEnabled(v)} />
          </SettingRow>
          <SettingRow title="Keyboard cadence" hint="Measures only the timing between key presses while this tab is focused. Characters are never read, stored or sent. Browsers do not allow websites to see keystrokes in other apps.">
            <Toggle label="Keyboard cadence" checked={set.keyboardEnabled} onChange={(v) => engine.setKeyboardEnabled(v)} />
          </SettingRow>
          <SettingRow title="Pause all monitoring" hint="Immediately stops the camera and removes keyboard listeners without changing the preferences above.">
            {s.monitoringPaused ? <Btn size="sm" variant="primary" onClick={() => engine.resumeMonitoring()}>Resume</Btn> : <Btn size="sm" onClick={() => engine.pauseMonitoring()}>Pause</Btn>}
          </SettingRow>
          <SettingRow title="Blink sensitivity" hint="High detects soft, partial blinks.">
            <Segmented value={set.blinkSensitivity} onChange={(v) => engine.updateSettings({ blinkSensitivity: v })} options={[{ value: "low", label: "Low" }, { value: "medium", label: "Med" }, { value: "high", label: "High" }]} />
          </SettingRow>
          <SettingRow title="Break-alert sensitivity" hint="How early the adaptive engine recommends breaks.">
            <Segmented value={set.riskSensitivity} onChange={(v) => engine.updateSettings({ riskSensitivity: v })} options={[{ value: "low", label: "Relaxed" }, { value: "medium", label: "Balanced" }, { value: "high", label: "Early" }]} />
          </SettingRow>
          <SettingRow title="Camera status">
            <Tag tone={s.camera.status === "running" ? "ok" : s.camera.status === "error" ? "bad" : "off"}>{s.camera.status}</Tag>
          </SettingRow>
          {s.camera.error && <p className="border-t border-zinc-800 pt-2 text-xs text-status-bad">{s.camera.error.message}</p>}
        </Panel>

        <Panel title="Notifications" index="02">
          <SettingRow title="Browser permission" hint="Desktop notifications for break recommendations, including when the tab is in the background.">
            <div className="flex items-center gap-2">
              <Tag tone={permTone}>{s.notifPermission === "default" ? "not asked" : s.notifPermission}</Tag>
              {(s.notifPermission === "default") && <Btn size="sm" variant="primary" icon={<Bell size={12} />} onClick={() => void engine.requestNotifications()}>Allow</Btn>}
            </div>
          </SettingRow>
          <SettingRow title="Send desktop notifications" hint="If off, or if permission is denied, in-app banners and toasts are used.">
            <Toggle label="Desktop notifications" checked={set.notificationsEnabled} onChange={(v) => engine.updateSettings({ notificationsEnabled: v })} />
          </SettingRow>
          <SettingRow title="Sound" hint="Short chime with each alert.">
            <Toggle label="Sound" checked={set.soundEnabled} onChange={(v) => engine.updateSettings({ soundEnabled: v })} />
          </SettingRow>
          <SettingRow title="20-20-20 eye-break reminders">
            <Toggle label="20-20-20" checked={set.eyeRuleEnabled} onChange={(v) => engine.updateSettings({ eyeRuleEnabled: v })} />
          </SettingRow>
          <SettingRow title="Posture alerts">
            <Toggle label="Posture alerts" checked={set.postureAlerts} onChange={(v) => engine.updateSettings({ postureAlerts: v })} />
          </SettingRow>
          <SettingRow title="Default postpone time">
            <NumberField label="Postpone minutes" value={set.postponeMin} min={1} max={60} unit="min" onChange={(v) => engine.updateSettings({ postponeMin: v })} />
          </SettingRow>
          <SettingRow title="Test notification" hint="Sends a sample break recommendation through every enabled channel.">
            <Btn size="sm" onClick={() => void engine.sendTestNotification()}>Send test</Btn>
          </SettingRow>
        </Panel>

        <Panel title="Focus timer" index="03">
          <SettingRow title="Mode"><Segmented value={set.mode} onChange={(v) => engine.updateSettings({ mode: v })} options={[{ value: "pomodoro", label: "Pomodoro" }, { value: "flow", label: "Flow" }]} /></SettingRow>
          <SettingRow title="Focus duration"><NumberField label="Focus" value={set.focusMin} min={1} max={180} unit="min" onChange={(v) => engine.updateSettings({ focusMin: v })} /></SettingRow>
          <SettingRow title="Short break"><NumberField label="Short break" value={set.shortBreakMin} min={1} max={60} unit="min" onChange={(v) => engine.updateSettings({ shortBreakMin: v })} /></SettingRow>
          <SettingRow title="Long break"><NumberField label="Long break" value={set.longBreakMin} min={1} max={90} unit="min" onChange={(v) => engine.updateSettings({ longBreakMin: v })} /></SettingRow>
          <SettingRow title="Cycles before long break"><NumberField label="Cycles" value={set.cyclesBeforeLong} min={2} max={8} unit="×" onChange={(v) => engine.updateSettings({ cyclesBeforeLong: v })} /></SettingRow>
          <SettingRow title="Auto-start breaks"><Toggle label="Auto-start breaks" checked={set.autoStartBreaks} onChange={(v) => engine.updateSettings({ autoStartBreaks: v })} /></SettingRow>
          <SettingRow title="Auto-resume focus after break"><Toggle label="Auto-resume" checked={set.autoResumeFocus} onChange={(v) => engine.updateSettings({ autoResumeFocus: v })} /></SettingRow>
        </Panel>

        <Panel title="Adaptive engine thresholds" index="04">
          <SettingRow title="Attention Needed at risk ≥"><NumberField label="Attention threshold" value={set.attentionThreshold} min={5} max={90} onChange={(v) => engine.updateSettings({ attentionThreshold: Math.min(v, set.fatigueThreshold - 1) })} /></SettingRow>
          <SettingRow title="Possible Screen Fatigue at risk ≥"><NumberField label="Fatigue threshold" value={set.fatigueThreshold} min={10} max={95} onChange={(v) => engine.updateSettings({ fatigueThreshold: Math.max(set.attentionThreshold + 1, Math.min(v, set.breakThreshold - 1)) })} /></SettingRow>
          <SettingRow title="Break Recommended at risk ≥"><NumberField label="Break threshold" value={set.breakThreshold} min={20} max={100} onChange={(v) => engine.updateSettings({ breakThreshold: Math.max(v, set.fatigueThreshold + 1) })} /></SettingRow>
          <SettingRow title="Minimum gap between recommendations" hint="Prevents notification spam."><NumberField label="Gap minutes" value={set.minRecGapMin} min={5} max={120} unit="min" onChange={(v) => engine.updateSettings({ minRecGapMin: v })} /></SettingRow>
          <SettingRow title="Posture deviation threshold"><NumberField label="Posture degrees" value={set.postureThresholdDeg} min={5} max={45} unit="deg" onChange={(v) => engine.updateSettings({ postureThresholdDeg: v })} /></SettingRow>
          <SettingRow title="Posture sustained for"><NumberField label="Posture minutes" value={set.postureSustainMin} min={1} max={30} unit="min" onChange={(v) => engine.updateSettings({ postureSustainMin: v })} /></SettingRow>
        </Panel>

        <Panel title="Personalisation & data" index="05">
          <SettingRow title="Recalibrate baseline" hint="Forget your learned blink, typing and posture baselines and learn them again from your next sessions.">
            <Btn size="sm" icon={<RefreshCw size={12} />} onClick={() => engine.recalibrate()}>Recalibrate</Btn>
          </SettingRow>
          <SettingRow title="Reset all data" hint="Deletes sessions, breaks, samples, recommendations and baselines stored in this browser. Settings are kept.">
            {!confirm ? (
              <Btn size="sm" variant="danger" icon={<Trash2 size={12} />} onClick={() => setConfirm(true)}>Reset data</Btn>
            ) : (
              <div className="flex gap-2">
                <Btn size="sm" variant="danger" onClick={() => { engine.resetData(true); setConfirm(false); }}>Confirm</Btn>
                <Btn size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Btn>
              </div>
            )}
          </SettingRow>
          <SettingRow title="Restore defaults" hint="Resets settings and data, and stops all monitoring.">
            <Btn size="sm" variant="danger" onClick={() => engine.resetData(false)}>Factory reset</Btn>
          </SettingRow>
        </Panel>

        <Panel title="Privacy" index="06">
          <ul className="space-y-2 text-xs leading-relaxed text-zinc-300">
            <li>— <span className="text-zinc-100">Camera:</span> frames are analysed in memory by MediaPipe running in your browser (WebAssembly/GPU). Video is never recorded, stored or uploaded. Only derived numbers (blink rate, head angles) are kept.</li>
            <li>— <span className="text-zinc-100">Keyboard:</span> only the time between key presses is measured. Key identity, typed text and passwords are never read, because the handler never accesses them.</li>
            <li>— <span className="text-zinc-100">Storage:</span> aggregated per-minute statistics live in this browser’s localStorage. There is no cloud database and no account.</li>
            <li>— <span className="text-zinc-100">Limits:</span> websites only receive keyboard events while their tab is focused. The camera pipeline keeps running in background tabs in Chrome/Edge; Firefox and Safari may throttle it.</li>
            <li>— <span className="text-zinc-100">Not medical:</span> BlinkFlow estimates behavioural patterns. It does not diagnose eye strain, fatigue, burnout or any condition.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
