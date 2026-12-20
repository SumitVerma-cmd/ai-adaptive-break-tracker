"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

export type Tone = "ok" | "warn" | "bad" | "info" | "off";

const DOT: Record<Tone, string> = {
  ok: "bg-status-ok",
  warn: "bg-status-warn",
  bad: "bg-status-bad",
  info: "bg-status-info",
  off: "bg-zinc-600",
};
export const TEXT: Record<Tone, string> = {
  ok: "text-status-ok",
  warn: "text-status-warn",
  bad: "text-status-bad",
  info: "text-status-info",
  off: "text-zinc-500",
};
export const BORDER: Record<Tone, string> = {
  ok: "border-status-ok",
  warn: "border-status-warn",
  bad: "border-status-bad",
  info: "border-status-info",
  off: "border-zinc-700",
};
export const FILL: Record<Tone, string> = DOT;

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export function Dot({ tone, blink }: { tone: Tone; blink?: boolean }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", DOT[tone], blink && "blip")} />;
}

/** Rectangular status tag (no pill shapes). */
export function Tag({ tone = "off", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex h-5 items-center gap-1.5 whitespace-nowrap border border-zinc-700 px-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-200">
      <Dot tone={tone} />
      {children}
    </span>
  );
}

export function Panel({
  title,
  index,
  right,
  children,
  className,
  bodyClass,
}: {
  title: string;
  index?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col border border-zinc-800 bg-zinc-900", className)}>
      <header className="flex h-8 shrink-0 items-center justify-between gap-3 border-b border-zinc-800 px-3">
        <h2 className="label flex items-center gap-2 !text-zinc-300">
          {index && <span className="text-zinc-500">{index}</span>}
          {title}
        </h2>
        {right && <div className="flex items-center gap-2">{right}</div>}
      </header>
      <div className={cn("min-w-0 flex-1 p-3", bodyClass)}>{children}</div>
    </section>
  );
}

export function Metric({
  label,
  value,
  unit,
  sub,
  tone,
  size = "lg",
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  tone?: Tone;
  size?: "md" | "lg" | "xl";
}) {
  const sz = size === "xl" ? "text-6xl" : size === "lg" ? "text-3xl" : "text-xl";
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <div className={cn("num mt-1 flex items-baseline gap-1.5 leading-none text-zinc-50", sz, tone && TEXT[tone])}>
        {value}
        {unit && <span className="label !text-[11px] !tracking-wider text-zinc-500">{unit}</span>}
      </div>
      {sub && <div className="mt-1.5 text-xs text-zinc-400">{sub}</div>}
    </div>
  );
}

export function Row({ label, value, tone }: { label: string; value: ReactNode; tone?: Tone }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3 border-b border-zinc-800 py-1.5 last:border-b-0">
      <span className="text-xs text-zinc-400">{label}</span>
      <span className={cn("num text-right text-xs text-zinc-100", tone && TEXT[tone])}>{value}</span>
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "default" | "danger" | "ghost";
  size?: "sm" | "md";
  icon?: ReactNode;
};

export function Btn({ variant = "default", size = "md", icon, className, children, ...rest }: BtnProps) {
  const v = {
    primary: "border-zinc-100 bg-zinc-100 text-zinc-950 hover:bg-white",
    default: "border-zinc-600 bg-transparent text-zinc-100 hover:bg-zinc-800",
    danger: "border-status-bad/70 bg-transparent text-status-bad hover:bg-status-bad/10",
    ghost: "border-transparent bg-transparent text-zinc-300 hover:bg-zinc-800",
  }[variant];
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[2px] border font-mono uppercase tracking-wider transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        size === "sm" ? "h-7 px-2.5 text-[10px]" : "h-8 px-3 text-[11px]",
        v,
        className
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-5 w-10 shrink-0 border transition-colors disabled:opacity-40",
        checked ? "border-zinc-100 bg-zinc-100" : "border-zinc-600 bg-zinc-950"
      )}
    >
      <span
        className={cn("absolute top-[2px] size-3.5 transition-all", checked ? "left-[22px] bg-zinc-950" : "left-[2px] bg-zinc-400")}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex border border-zinc-600">
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            "h-7 px-3 font-mono text-[10px] uppercase tracking-wider transition-colors",
            i > 0 && "border-l border-zinc-600",
            value === o.value ? "bg-zinc-100 text-zinc-950" : "text-zinc-300 hover:bg-zinc-800"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SettingRow({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-zinc-800 py-3 last:border-b-0">
      <div className="min-w-0">
        <div className="text-sm text-zinc-100">{title}</div>
        {hint && <div className="mt-0.5 max-w-xl text-xs leading-relaxed text-zinc-400">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="number"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        className="w-20"
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
      />
      {unit && <span className="label">{unit}</span>}
    </div>
  );
}

/** Flat segmented bar (0..1). */
export function Bar({ value, tone = "info", segments = 20 }: { value: number; tone?: Tone; segments?: number }) {
  const on = Math.round(Math.min(1, Math.max(0, value)) * segments);
  return (
    <div className="flex h-2 gap-px" role="meter" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      {Array.from({ length: segments }, (_, i) => (
        <span key={i} className={cn("h-full flex-1", i < on ? FILL[tone] : "bg-zinc-800")} />
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-24 flex-col items-start justify-center gap-1 border border-dashed border-zinc-700 p-4">
      <div className="label !text-zinc-300">{title}</div>
      {children && <div className="text-xs leading-relaxed text-zinc-400">{children}</div>}
    </div>
  );
}

export function PageHeader({ index, title, sub, right }: { index: string; title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-4">
      <div>
        <div className="label">{index}</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-50">{title}</h1>
        {sub && <p className="mt-1 max-w-2xl text-sm text-zinc-400">{sub}</p>}
      </div>
      {right && <div className="flex items-center gap-2">{right}</div>}
    </div>
  );
}

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const mm = String(m).padStart(2, "0");
  const sss = String(ss).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${sss}` : `${mm}:${sss}`;
}

export function fmtMin(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function fmtDay(ms: number): string {
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}

export function riskTone(state: string): Tone {
  return state === "Normal" ? "ok" : state === "Attention Needed" ? "info" : state === "Possible Screen Fatigue" ? "warn" : "bad";
}
