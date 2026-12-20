"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Activity, BarChart3, Brain, Eye, LayoutDashboard, Pause, Play, Settings, Timer, UserRound } from "lucide-react";
import { getEngine, useEngineInit, useSnapshot } from "@/lib/useEngine";
import { Btn, Dot, cn, fmtClock, type Tone } from "./ui";
import { Overlays } from "./Overlays";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/focus", label: "Focus Session", icon: Timer },
  { href: "/eyes", label: "Eye Monitoring", icon: Eye },
  { href: "/posture", label: "Posture Analysis", icon: UserRound },
  { href: "/insights", label: "AI Insights", icon: Brain },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: ReactNode }) {
  useEngineInit();
  const pathname = usePathname();
  const s = useSnapshot();
  const engine = getEngine();

  const camTone: Tone =
    s.camera.status === "running" ? (s.camera.faceDetected ? "ok" : "warn") : s.camera.status === "error" ? "bad" : s.camera.status === "off" ? "off" : "info";
  const camText =
    s.camera.status === "running"
      ? s.camera.faceDetected
        ? `LIVE ${s.camera.fps}FPS`
        : "NO FACE"
      : s.camera.status === "error"
        ? "ERROR"
        : s.camera.status === "off"
          ? "OFF"
          : "INIT";
  const keyTone: Tone = s.keyboard.listening ? (s.keyboard.windowFocused ? "ok" : "warn") : "off";
  const keyText = s.keyboard.listening ? (s.keyboard.windowFocused ? "LISTENING" : "TAB UNFOCUSED") : "OFF";
  const notifTone: Tone = s.notifPermission === "granted" && s.settings.notificationsEnabled ? "ok" : s.notifPermission === "denied" ? "bad" : "off";
  const notifText = s.notifPermission === "granted" ? (s.settings.notificationsEnabled ? "ON" : "MUTED") : s.notifPermission === "denied" ? "BLOCKED" : s.notifPermission === "unsupported" ? "N/A" : "NOT ASKED";
  const anySensor = s.camera.status === "running" || s.keyboard.listening;
  const canResume = s.monitoringPaused || (!anySensor && (s.settings.cameraEnabled || s.settings.keyboardEnabled));

  const current = NAV.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)));
  const sv = s.session;

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-zinc-800 bg-zinc-950 lg:flex">
        <div className="border-b border-zinc-800 px-4 py-4">
          <div className="flex items-center gap-2">
            <span className="grid size-6 place-items-center border border-zinc-100 text-zinc-100">
              <Eye size={14} strokeWidth={2} />
            </span>
            <span className="font-mono text-sm font-bold tracking-[0.2em] text-zinc-50">BLINKFLOW</span>
          </div>
          <div className="label mt-2 !text-[9px] !leading-relaxed">Work in flow.
            <br />
            Rest in rhythm.</div>
        </div>
        <nav className="flex-1 overflow-y-auto" aria-label="Primary">
          {NAV.map((n, i) => {
            const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
            const Icon = n.icon;
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-3 border-b border-l-2 border-b-zinc-900 px-4 text-[13px] transition-colors",
                  active ? "border-l-zinc-100 bg-zinc-900 text-zinc-50" : "border-l-transparent text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-100"
                )}
              >
                <span className="num w-4 text-[10px] text-zinc-600">{String(i + 1).padStart(2, "0")}</span>
                <Icon size={15} strokeWidth={1.75} />
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-zinc-800 p-4">
          <div className="label mb-2">Sensors</div>
          <StatusLine label="CAM" tone={camTone} text={camText} />
          <StatusLine label="KEY" tone={keyTone} text={keyText} />
          <StatusLine label="NTF" tone={notifTone} text={notifText} />
          <div className="mt-3">
            {anySensor ? (
              <Btn size="sm" className="w-full" icon={<Pause size={12} />} onClick={() => engine.pauseMonitoring()}>
                Pause monitoring
              </Btn>
            ) : (
              <Btn size="sm" className="w-full" disabled={!canResume} icon={<Play size={12} />} onClick={() => engine.resumeMonitoring()}>
                Resume monitoring
              </Btn>
            )}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <nav className="flex overflow-x-auto border-b border-zinc-800 bg-zinc-950 lg:hidden" aria-label="Primary mobile">
          {NAV.map((n) => {
            const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cn("h-10 shrink-0 border-r border-zinc-800 px-3 font-mono text-[10px] uppercase leading-10 tracking-wider", active ? "bg-zinc-100 text-zinc-950" : "text-zinc-400")}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <header className="flex h-10 items-center justify-between gap-4 border-b border-zinc-800 bg-zinc-950 px-6">
          <div className="label !text-zinc-300">{current?.label ?? "BlinkFlow"}</div>
          <div className="flex items-center gap-5">
            {sv.phase !== "idle" && (
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-zinc-300">
                <Dot tone={sv.phase === "focus" ? "ok" : "info"} blink={sv.running} />
                {sv.phase === "focus" ? "Focus" : "Break"}
                <span className="num text-zinc-50">{fmtClock(sv.remainingSec ?? sv.elapsedSec)}</span>
              </div>
            )}
            <div className="hidden items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-zinc-400 sm:flex">
              <Activity size={12} />
              {anySensor ? "Monitoring active" : "Monitoring idle"}
            </div>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4 sm:p-6">
          <Overlays />
          {children}
        </main>
      </div>
    </div>
  );
}

function StatusLine({ label, tone, text }: { label: string; tone: Tone; text: string }) {
  return (
    <div className="flex h-6 items-center justify-between border-b border-zinc-900 font-mono text-[10px] uppercase tracking-wider">
      <span className="text-zinc-500">{label}</span>
      <span className="flex items-center gap-2 text-zinc-200">
        <Dot tone={tone} />
        {text}
      </span>
    </div>
  );
}
