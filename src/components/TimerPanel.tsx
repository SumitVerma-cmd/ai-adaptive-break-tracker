"use client";

import { Coffee, Eye, Flag, Pause, Play, RotateCcw, Timer as TimerIcon } from "lucide-react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { Btn, Dot, Panel, Tag, cn, fmtClock } from "./ui";
import { breakLabel } from "./Overlays";

export function TimerPanel({ large = false }: { large?: boolean }) {
  const s = useSnapshot();
  const engine = getEngine();
  const sv = s.session;
  const pomodoro = s.settings.mode === "pomodoro";
  const shown = sv.phase === "idle" ? (pomodoro ? s.settings.focusMin * 60 : 0) : (sv.remainingSec ?? sv.elapsedSec);
  const label =
    sv.phase === "idle" ? "Ready" : sv.phase === "focus" ? (sv.paused ? "Focus · paused" : "Focus") : `${breakLabel(sv.breakKind)}${sv.paused ? " · paused" : ""}`;
  const tone = sv.phase === "idle" ? "off" : sv.phase === "focus" ? (sv.paused ? "warn" : "ok") : "info";

  return (
    <Panel
      title="Focus timer"
      index="01"
      right={<Tag tone="off">{pomodoro ? `Pomodoro ${s.settings.focusMin}/${s.settings.shortBreakMin}/${s.settings.longBreakMin}` : "Flow · count-up"}</Tag>}
    >
      <div className="flex items-center gap-2 label !text-zinc-300">
        <Dot tone={tone} blink={sv.running} />
        {label}
      </div>
      <div className={cn("num mt-2 leading-none text-zinc-50", large ? "text-8xl" : "text-7xl")} aria-live="off">
        {fmtClock(shown)}
      </div>
      <div className="mt-4 h-1.5 bg-zinc-800">
        <div className={cn("h-full", sv.phase === "break" ? "bg-status-info" : "bg-status-ok")} style={{ width: `${(sv.phase === "idle" ? 0 : sv.progress) * 100}%` }} />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <div className="flex items-center gap-1" aria-label={`Cycle ${sv.cycle} of ${s.settings.cyclesBeforeLong}`}>
          {Array.from({ length: s.settings.cyclesBeforeLong }, (_, i) => (
            <span key={i} className={cn("size-2.5 border border-zinc-600", i < sv.cycle && "bg-zinc-100")} />
          ))}
          <span className="label ml-2">
            Cycle {Math.min(sv.cycle + (sv.phase === "focus" ? 1 : 0), s.settings.cyclesBeforeLong)}/{s.settings.cyclesBeforeLong}
          </span>
        </div>
        <span className="label">{sv.phase === "idle" ? "" : `Elapsed ${fmtClock(sv.elapsedSec)}`}</span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {sv.phase === "idle" && (
          <Btn variant="primary" icon={<Play size={13} />} onClick={() => engine.startFocus()}>
            Start focus
          </Btn>
        )}
        {sv.phase !== "idle" && sv.paused && (
          <Btn variant="primary" icon={<Play size={13} />} onClick={() => engine.resumeSession()}>
            Resume
          </Btn>
        )}
        {sv.phase !== "idle" && !sv.paused && (
          <Btn icon={<Pause size={13} />} onClick={() => engine.pauseSession()}>
            Pause
          </Btn>
        )}
        {sv.phase === "focus" && (
          <Btn icon={<Flag size={13} />} onClick={() => engine.finishFocus()}>
            {pomodoro ? "End early" : "Finish"}
          </Btn>
        )}
        {sv.phase === "break" && (
          <Btn variant="primary" icon={<TimerIcon size={13} />} onClick={() => engine.startFocus()}>
            Resume focus
          </Btn>
        )}
        {sv.phase !== "idle" && (
          <Btn variant="danger" icon={<RotateCcw size={13} />} onClick={() => engine.resetSession()}>
            Reset
          </Btn>
        )}
      </div>

      <div className="mt-4 border-t border-zinc-800 pt-3">
        <div className="label mb-2">Start a break now</div>
        <div className="flex flex-wrap gap-2">
          <Btn size="sm" icon={<Eye size={12} />} onClick={() => engine.startBreak("eye", "manual")}>
            Eye 20s
          </Btn>
          <Btn size="sm" icon={<Coffee size={12} />} onClick={() => engine.startBreak("short", "manual")}>
            Short {s.settings.shortBreakMin}m
          </Btn>
          <Btn size="sm" icon={<Coffee size={12} />} onClick={() => engine.startBreak("long", "manual")}>
            Long {s.settings.longBreakMin}m
          </Btn>
        </div>
      </div>
    </Panel>
  );
}
