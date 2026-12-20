"use client";

import { AlarmClock, BellRing, Coffee, Eye, Pause, Play, SkipForward, X } from "lucide-react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import type { BreakKind } from "@/lib/types";
import { Btn, Dot, TEXT, cn, fmtClock, riskTone, type Tone } from "./ui";

export function breakLabel(kind: BreakKind | null) {
  return kind === "eye" ? "Eye break (20-20-20)" : kind === "long" ? "Long break" : kind === "away" ? "Away" : "Short break";
}

/** Recommendation banner, active-break strip and toasts. Mounted once in the shell. */
export function Overlays() {
  const s = useSnapshot();
  const engine = getEngine();
  const rec = s.activeRec;
  const sv = s.session;

  const toneBorder: Record<Tone, string> = {
    ok: "border-l-status-ok",
    warn: "border-l-status-warn",
    bad: "border-l-status-bad",
    info: "border-l-status-info",
    off: "border-l-zinc-600",
  };

  return (
    <>
      {rec && (
        <div role="alert" className="mb-6 border border-zinc-700 border-l-4 border-l-status-warn bg-zinc-900">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-2">
            <div className="label flex items-center gap-2 !text-status-warn">
              <BellRing size={13} />
              {rec.source === "20-20-20" ? "Eye break · 20-20-20" : "Adaptive break recommendation"}
            </div>
            <div className="label">
              Risk <span className="num text-zinc-100">{rec.score}</span>/100 · {rec.state}
            </div>
          </div>
          <div className="px-4 py-3">
            <p className="max-w-4xl text-sm leading-relaxed text-zinc-100">{rec.headline}</p>
            {rec.reasons.length > 0 && (
              <ul className="mt-2 space-y-0.5">
                {rec.reasons.map((r, i) => (
                  <li key={i} className="num text-[11px] text-zinc-400">
                    — {r}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Btn variant="primary" icon={<Coffee size={13} />} onClick={() => engine.acceptRec()}>
                Start {breakLabel(rec.kind).toLowerCase()}
              </Btn>
              <Btn icon={<AlarmClock size={13} />} onClick={() => engine.postponeRec()}>
                Postpone {s.settings.postponeMin} min
              </Btn>
              <Btn icon={<AlarmClock size={13} />} onClick={() => engine.postponeRec(15)}>
                Postpone 15 min
              </Btn>
              <Btn variant="ghost" icon={<X size={13} />} onClick={() => engine.dismissRec()}>
                Dismiss
              </Btn>
            </div>
          </div>
        </div>
      )}

      {sv.phase === "break" && (
        <div className="fixed bottom-4 right-4 z-40 w-80 border border-zinc-600 bg-zinc-950 shadow-[0_0_0_1px_#09090b]">
          <div className="flex h-8 items-center justify-between border-b border-zinc-800 px-3">
            <span className="label flex items-center gap-2 !text-zinc-200">
              <Dot tone="info" blink={sv.running} />
              {breakLabel(sv.breakKind)}
            </span>
            <span className="label">{sv.paused ? "Paused" : "Active"}</span>
          </div>
          <div className="p-3">
            <div className="num text-5xl leading-none text-zinc-50">{fmtClock(sv.remainingSec ?? 0)}</div>
            <div className="mt-3 h-1 bg-zinc-800">
              <div className="h-full bg-status-info" style={{ width: `${sv.progress * 100}%` }} />
            </div>
            <p className="mt-3 flex gap-2 text-xs leading-relaxed text-zinc-300">
              <Eye size={14} className="mt-0.5 shrink-0" />
              {sv.breakKind === "eye"
                ? "Look at something about 20 feet (6 m) away. Blink slowly and fully a few times."
                : "Step away from the screen. Stand, stretch, drink some water, look into the distance."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {sv.paused ? (
                <Btn size="sm" icon={<Play size={12} />} onClick={() => engine.resumeSession()}>
                  Resume
                </Btn>
              ) : (
                <Btn size="sm" icon={<Pause size={12} />} onClick={() => engine.pauseSession()}>
                  Pause
                </Btn>
              )}
              <Btn size="sm" onClick={() => engine.extendBreak(1)}>
                +1 min
              </Btn>
              <Btn size="sm" icon={<SkipForward size={12} />} onClick={() => engine.skipBreak()}>
                Skip
              </Btn>
              <Btn size="sm" variant="primary" onClick={() => engine.startFocus()}>
                Resume focus
              </Btn>
            </div>
          </div>
        </div>
      )}

      <div className="pointer-events-none fixed right-4 top-14 z-50 flex w-80 flex-col gap-2" aria-live="polite">
        {s.toasts.map((t) => (
          <div key={t.id} className={cn("pointer-events-auto border border-zinc-700 border-l-4 bg-zinc-950 p-3", toneBorder[t.tone])}>
            <div className="flex items-start justify-between gap-2">
              <div className="label !text-zinc-100">{t.title}</div>
              <button aria-label="Dismiss notification" onClick={() => engine.dismissToast(t.id)} className="text-zinc-500 hover:text-zinc-100">
                <X size={13} />
              </button>
            </div>
            {t.body && <p className="mt-1 text-xs leading-relaxed text-zinc-400">{t.body}</p>}
          </div>
        ))}
      </div>
    </>
  );
}

export function RiskText({ state }: { state: string }) {
  return <span className={TEXT[riskTone(state)]}>{state}</span>;
}
