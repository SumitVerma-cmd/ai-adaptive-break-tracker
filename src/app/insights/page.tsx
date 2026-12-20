"use client";

import { useMemo } from "react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { assessBurnout } from "@/lib/ai/burnout";
import { DEFAULT_WEIGHTS } from "@/lib/ai/fatigue";
import { calibrationProgress } from "@/lib/ai/baseline";
import { recCounts } from "@/lib/stats";
import { Bar, Btn, Dot, Empty, Metric, PageHeader, Panel, Row, Tag, fmtTime, riskTone, type Tone } from "@/components/ui";

const BURN_TONE: Record<string, Tone> = { Balanced: "ok", "Workload Increasing": "warn", "Recovery Recommended": "bad" };
const REC_TONE: Record<string, Tone> = { accepted: "ok", postponed: "warn", dismissed: "off", expired: "off", pending: "info" };

export default function InsightsPage() {
  const s = useSnapshot();
  const engine = getEngine();
  const risk = s.risk;
  const tone = riskTone(risk.state);
  const cal = calibrationProgress(s.baseline);
  const minute = Math.floor(s.now / 60000);
  const burnout = useMemo(
    () => assessBurnout(minute * 60000, s.data.stretches, s.data.breaks, s.data.recs, s.data.samples, s.work.workSec),
    [minute, s.data.stretches, s.data.breaks, s.data.recs, s.data.samples, s.work.workSec]
  );
  const counts = recCounts(s.data.recs);
  const recs = [...s.data.recs].reverse().slice(0, 12);
  const th = s.settings;

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        index="05 / AI insights"
        title="AI Insights"
        sub="A transparent weighted statistical model, with no random values. Every score below is computed from your measured indicators, and each recommendation explains why."
        right={<Tag tone={tone}>{risk.state}</Tag>}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel title="Current assessment" index="01" className="xl:col-span-5">
          <div className="flex items-end justify-between">
            <Metric label="Fatigue-risk index" value={Math.round(risk.score)} unit="/100" size="xl" tone={tone} />
            <div className="text-right">
              <div className="label">Confidence</div>
              <div className="num uppercase">{risk.confidence}</div>
              <div className="label mt-2">Active indicators</div>
              <div className="num">{risk.active.length}</div>
            </div>
          </div>
          <div className="mt-4"><Bar value={risk.score / 100} tone={tone} /></div>
          <p className="mt-4 border-t border-zinc-800 pt-3 text-sm leading-relaxed text-zinc-100">{risk.headline}</p>
          {risk.reasons.length > 0 && (
            <ul className="mt-2 space-y-0.5">{risk.reasons.map((r, i) => <li key={i} className="num text-[11px] text-zinc-400">— {r}</li>)}</ul>
          )}
          <p className="mt-3 text-[11px] text-zinc-500">This estimates behavioural patterns that are often associated with screen fatigue. It is not a medical assessment.</p>
        </Panel>

        <Panel title="Model components" index="02" className="xl:col-span-7" bodyClass="!p-0">
          <table className="w-full text-xs">
            <thead>
              <tr className="label border-b border-zinc-800 text-left">
                <th className="px-3 py-2 font-normal">Indicator</th><th className="px-3 py-2 font-normal">Weight</th><th className="px-3 py-2 font-normal">Value</th><th className="w-40 px-3 py-2 font-normal">Level</th><th className="px-3 py-2 font-normal">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {risk.components.map((c) => (
                <tr key={c.key} className="border-b border-zinc-800 align-top last:border-b-0">
                  <td className="px-3 py-2 text-zinc-100"><span className="flex items-center gap-2"><Dot tone={!c.available ? "off" : c.value >= 0.4 ? "warn" : "ok"} />{c.label}</span></td>
                  <td className="num px-3 py-2 text-zinc-400">{(DEFAULT_WEIGHTS[c.key] * 100).toFixed(0)}%</td>
                  <td className="num px-3 py-2 text-zinc-100">{c.available ? c.value.toFixed(2) : "n/a"}</td>
                  <td className="px-3 py-2"><Bar value={c.available ? c.value : 0} tone={c.value >= 0.4 ? "warn" : "info"} segments={12} /></td>
                  <td className="px-3 py-2 text-zinc-400">{c.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-zinc-800 p-3 text-[11px] leading-relaxed text-zinc-500">
            risk = 100 × Σ(weight × component) ÷ Σ(weight of available components). Sensors that are off are excluded and weights renormalised. Z-scores: blink{" "}
            <span className="num text-zinc-300">{risk.z.blink !== null ? risk.z.blink.toFixed(1) : "n/a"}</span>, typing slowdown{" "}
            <span className="num text-zinc-300">{risk.z.typing !== null ? (risk.z.typing * 100).toFixed(0) + "%" : "n/a"}</span>.
          </div>
        </Panel>

        <Panel title="State thresholds" index="03" className="xl:col-span-4">
          <Row label="Normal" value={`< ${th.attentionThreshold}`} />
          <Row label="Attention Needed" value={`≥ ${th.attentionThreshold}`} />
          <Row label="Possible Screen Fatigue" value={`≥ ${th.fatigueThreshold} + 1 indicator`} />
          <Row label="Break Recommended" value={`≥ ${th.breakThreshold} + 2 indicators, or ≥ ${th.fatigueThreshold} after 90 min`} />
          <p className="mt-2 text-[11px] text-zinc-500">Thresholds and alert sensitivity are configurable in Settings. Recommendations wait for a natural pause in typing, and are spaced at least {th.minRecGapMin} min apart.</p>
        </Panel>

        <Panel title="Personal baseline" index="04" className="xl:col-span-4" right={<Btn size="sm" variant="danger" onClick={() => engine.recalibrate()}>Recalibrate</Btn>}>
          <div className="space-y-3">
            <div><div className="mb-1 flex justify-between text-xs"><span className="text-zinc-400">Blink rate</span><span className="num">{cal.blink >= 1 ? `${s.baseline.blink.mean.toFixed(1)}/min` : `${s.baseline.blink.n}/8 min`}</span></div><Bar value={cal.blink} tone={cal.blink >= 1 ? "ok" : "info"} segments={16} /></div>
            <div><div className="mb-1 flex justify-between text-xs"><span className="text-zinc-400">Typing cadence</span><span className="num">{cal.typing >= 1 ? `${s.baseline.typing.meanInterval.toFixed(0)} ms` : `${s.baseline.typing.n}/5 min`}</span></div><Bar value={cal.typing} tone={cal.typing >= 1 ? "ok" : "info"} segments={16} /></div>
            <div><div className="mb-1 flex justify-between text-xs"><span className="text-zinc-400">Head posture</span><span className="num">{cal.posture ? "set" : "pending"}</span></div><Bar value={cal.posture} tone={cal.posture ? "ok" : "info"} segments={16} /></div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">Learned from your own working minutes. After calibration only “Normal” minutes refine it, so tired periods never become your baseline.</p>
        </Panel>

        <Panel title="Recommendation history" index="05" className="xl:col-span-4" bodyClass="!p-0">
          <div className="grid grid-cols-4 border-b border-zinc-800">
            {(["accepted", "postponed", "dismissed", "expired"] as const).map((k) => (
              <div key={k} className="border-r border-zinc-800 p-3 last:border-r-0"><div className="label">{k}</div><div className="num mt-1 text-xl">{counts[k]}</div></div>
            ))}
          </div>
          {recs.length === 0 ? (
            <div className="p-3"><Empty title="No recommendations yet">They appear when your indicators suggest a break, or when the 20-20-20 reminder fires.</Empty></div>
          ) : (
            <ul className="max-h-64 overflow-y-auto">
              {recs.map((r) => (
                <li key={r.id} className="border-b border-zinc-800 px-3 py-2 last:border-b-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="num text-zinc-400">{new Date(r.t).toLocaleDateString([], { month: "short", day: "numeric" })} {fmtTime(r.t)}</span>
                    <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider"><Dot tone={REC_TONE[r.status]} />{r.status}</span>
                  </div>
                  <div className="mt-1 text-xs text-zinc-300">{r.source === "20-20-20" ? "20-20-20 eye break" : `Adaptive · ${r.kind} · risk ${r.score}`}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Burnout awareness" index="06" className="xl:col-span-12" right={<Tag tone={BURN_TONE[burnout.status]}>{burnout.status}</Tag>}>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              {!burnout.hasData && <Empty title="Not enough data">Work patterns are analysed from tracked work stretches, breaks and recommendations. Use BlinkFlow for a few days.</Empty>}
              {burnout.hasData && burnout.factors.map((f) => (
                <div key={f.label} className="border-b border-zinc-800 py-2 last:border-b-0">
                  <div className="flex items-center justify-between text-xs"><span className="text-zinc-200">{f.label}</span><span className="num text-zinc-400">{f.points}/{f.max}</span></div>
                  <div className="mt-1"><Bar value={f.points / f.max} tone={f.points / f.max >= 0.5 ? "warn" : "info"} segments={20} /></div>
                  <div className="mt-1 text-[11px] text-zinc-500">{f.detail}</div>
                </div>
              ))}
            </div>
            <div>
              <div className="label mb-2">Suggestions</div>
              <ul className="space-y-2 text-sm leading-relaxed text-zinc-300">
                {burnout.suggestions.map((t, i) => <li key={i}>— {t}</li>)}
              </ul>
              <p className="mt-4 border-t border-zinc-800 pt-3 text-[11px] leading-relaxed text-zinc-500">
                This module reflects workload and recovery patterns only. It does not diagnose burnout or any mental-health condition. If you are struggling, please talk to someone you trust or a qualified professional.
              </p>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
