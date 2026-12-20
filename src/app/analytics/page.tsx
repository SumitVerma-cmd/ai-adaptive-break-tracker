"use client";

import { useMemo, useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { DAY_MS, bucketFor, bucketSeries, dayRows, recCounts, startOfDay } from "@/lib/stats";
import { BarSeries, LineSeries } from "@/components/charts";
import { Btn, Dot, Empty, Metric, PageHeader, Panel, Segmented, fmtMin, fmtTime, type Tone } from "@/components/ui";

type Preset = "today" | "7d" | "30d" | "custom";
const REC_TONE: Record<string, Tone> = { accepted: "ok", postponed: "warn", dismissed: "off", expired: "off", pending: "info" };

function toInput(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function AnalyticsPage() {
  const s = useSnapshot();
  const engine = getEngine();
  const today = startOfDay(s.now);
  const [preset, setPreset] = useState<Preset>("7d");
  const [fromStr, setFromStr] = useState(() => toInput(Date.now() - 6 * DAY_MS));
  const [toStr, setToStr] = useState(() => toInput(Date.now()));
  const [confirm, setConfirm] = useState(false);

  const { from, to } = useMemo(() => {
    if (preset === "today") return { from: today, to: today + DAY_MS - 1 };
    if (preset === "7d") return { from: today - 6 * DAY_MS, to: today + DAY_MS - 1 };
    if (preset === "30d") return { from: today - 29 * DAY_MS, to: today + DAY_MS - 1 };
    const f = startOfDay(new Date(fromStr + "T00:00:00").getTime() || today);
    const t = startOfDay(new Date(toStr + "T00:00:00").getTime() || today) + DAY_MS - 1;
    return { from: Math.min(f, t), to: Math.max(f, t) };
  }, [preset, fromStr, toStr, today]);

  const { sessions, breaks, samples, recs } = s.data;
  const rows = useMemo(() => dayRows(sessions, breaks, from, to), [sessions, breaks, from, to]);
  const inRange = <T extends { t?: number; startedAt?: number }>(x: T) => {
    const t = x.t ?? x.startedAt ?? 0;
    return t >= from && t <= to;
  };
  const ss = useMemo(() => sessions.filter(inRange), [sessions, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const bb = useMemo(() => breaks.filter((b) => inRange(b) && b.kind !== "away" && b.durationSec >= 10), [breaks, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const rr = useMemo(() => recs.filter(inRange).reverse(), [recs, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const bucket = bucketFor(from, to);
  const tf = bucket >= DAY_MS ? "day" : bucket >= 3600_000 ? "datetime" : "time";
  const blink = useMemo(() => bucketSeries(samples, from, to, (x) => x.blinkRate, bucket), [samples, from, to, bucket]);
  const posture = useMemo(() => bucketSeries(samples, from, to, (x) => x.postureDev, bucket), [samples, from, to, bucket]);
  const cadence = useMemo(() => bucketSeries(samples, from, to, (x) => x.keyCpm, bucket), [samples, from, to, bucket]);
  const risk = useMemo(() => bucketSeries(samples, from, to, (x) => x.risk, bucket), [samples, from, to, bucket]);

  const totalFocus = ss.reduce((a, x) => a + x.durationSec, 0);
  const completed = ss.filter((x) => x.completed).length;
  const avgSession = ss.length ? totalFocus / ss.length : 0;
  const days = rows.length;
  const counts = recCounts(rr);
  const multi = days > 1;

  const exportData = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), range: { from, to }, sessions: ss, breaks: bb, recommendations: rr, minuteSamples: samples.filter(inRange) }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `blinkflow-${toInput(from)}_${toInput(to)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        index="06 / Analytics"
        title="Analytics"
        sub="Everything here is computed from statistics recorded locally on this device. No typed content, no images."
        right={
          <>
            <Btn size="sm" icon={<Download size={12} />} onClick={exportData}>Export JSON</Btn>
            {!confirm ? (
              <Btn size="sm" variant="danger" icon={<Trash2 size={12} />} onClick={() => setConfirm(true)}>Reset data</Btn>
            ) : (
              <>
                <Btn size="sm" variant="danger" onClick={() => { engine.resetData(true); setConfirm(false); }}>Confirm delete all</Btn>
                <Btn size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Btn>
              </>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-4 border border-zinc-800 bg-zinc-900 p-3">
        <span className="label">Range</span>
        <Segmented value={preset} onChange={setPreset} options={[{ value: "today", label: "Today" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }, { value: "custom", label: "Custom" }]} />
        {preset === "custom" && (
          <div className="flex items-center gap-2">
            <input type="date" aria-label="From date" value={fromStr} max={toStr} onChange={(e) => setFromStr(e.target.value)} />
            <span className="label">to</span>
            <input type="date" aria-label="To date" value={toStr} min={fromStr} max={toInput(s.now)} onChange={(e) => setToStr(e.target.value)} />
          </div>
        )}
        <span className="num ml-auto text-xs text-zinc-400">{new Date(from).toLocaleDateString()} → {new Date(to).toLocaleDateString()} · {days} day{days === 1 ? "" : "s"}</span>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel title="Summary" index="01" className="xl:col-span-12">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Metric label="Focus time" value={fmtMin(totalFocus)} size="md" />
            <Metric label="Daily average" value={fmtMin(totalFocus / Math.max(1, days))} size="md" />
            <Metric label="Sessions" value={ss.length} sub={`${completed} completed`} size="md" />
            <Metric label="Avg session" value={fmtMin(avgSession)} size="md" />
            <Metric label="Breaks" value={bb.length} sub={`${(bb.length / Math.max(1, days)).toFixed(1)} / day`} size="md" />
            <Metric label="Recommendations" value={rr.length} sub={`${counts.accepted} accepted`} size="md" />
          </div>
        </Panel>

        <Panel title={multi ? "Daily focus time (min)" : "Focus time today (min)"} index="02" className="xl:col-span-6">
          <BarSeries data={rows} xKey="label" yKey="focusMin" unit="min" />
        </Panel>
        <Panel title="Completed focus sessions" index="03" className="xl:col-span-6">
          <BarSeries data={rows} xKey="label" yKey="completed" color="#22c55e" />
        </Panel>
        <Panel title="Average session length (min)" index="04" className="xl:col-span-6">
          <BarSeries data={rows} xKey="label" yKey="avgSessionMin" unit="min" color="#a1a1aa" />
        </Panel>
        <Panel title="Break frequency" index="05" className="xl:col-span-6">
          <BarSeries data={rows} xKey="label" yKey="breaks" color="#38bdf8" />
        </Panel>
        <Panel title="Blink-rate history (/min)" index="06" className="xl:col-span-6">
          <LineSeries data={blink} unit="/min" timeFormat={tf} domain={[0, "auto"]} refY={s.eyes.baselineMean} refLabel="baseline" />
        </Panel>
        <Panel title="Posture deviation history (°)" index="07" className="xl:col-span-6">
          <LineSeries data={posture} unit="°" timeFormat={tf} color="#fbbf24" refY={s.settings.postureThresholdDeg} refLabel="threshold" />
        </Panel>
        <Panel title="Keyboard cadence (keystrokes/min)" index="08" className="xl:col-span-6">
          <LineSeries data={cadence} unit="/min" timeFormat={tf} color="#22c55e" emptyText="Enable keyboard cadence in Settings. Only timing statistics are recorded." />
        </Panel>
        <Panel title="Fatigue-risk index history" index="09" className="xl:col-span-6">
          <LineSeries data={risk} timeFormat={tf} color="#ef4444" domain={[0, 100]} refY={s.settings.breakThreshold} refLabel="break" />
        </Panel>

        <Panel title="AI recommendation history" index="10" className="xl:col-span-12" bodyClass="!p-0">
          {rr.length === 0 ? (
            <div className="p-3"><Empty title="No recommendations in this range">They are generated from your measured indicators and the 20-20-20 guideline.</Empty></div>
          ) : (
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-zinc-900">
                  <tr className="label border-b border-zinc-800 text-left"><th className="px-3 py-2 font-normal">When</th><th className="px-3 py-2 font-normal">Type</th><th className="px-3 py-2 font-normal">Risk</th><th className="px-3 py-2 font-normal">Why</th><th className="px-3 py-2 font-normal">Outcome</th></tr>
                </thead>
                <tbody>
                  {rr.map((r) => (
                    <tr key={r.id} className="border-b border-zinc-800 align-top last:border-b-0">
                      <td className="num whitespace-nowrap px-3 py-2 text-zinc-300">{new Date(r.t).toLocaleDateString([], { month: "short", day: "numeric" })} {fmtTime(r.t)}</td>
                      <td className="px-3 py-2 text-zinc-200">{r.source === "20-20-20" ? "20-20-20" : `Adaptive · ${r.kind}`}</td>
                      <td className="num px-3 py-2">{r.score}</td>
                      <td className="max-w-xl px-3 py-2 text-zinc-400">{r.headline}</td>
                      <td className="px-3 py-2"><span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider"><Dot tone={REC_TONE[r.status]} />{r.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
