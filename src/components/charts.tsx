"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Empty } from "./ui";

const subscribe = () => () => {};
function useMounted() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

const TT = {
  contentStyle: { background: "#18181b", border: "1px solid #3f3f46", borderRadius: 2, fontFamily: "var(--font-mono)", fontSize: 11, color: "#e4e4e7" },
  labelStyle: { color: "#a1a1aa" },
  cursor: { stroke: "#52525b", fill: "#27272a" },
} as const;
const AXIS = { stroke: "#3f3f46", tickLine: false, tick: { fill: "#a1a1aa", fontSize: 10, fontFamily: "var(--font-mono)" } } as const;

function Box({ height, children }: { height: number; children: ReactNode }) {
  const mounted = useMounted();
  return <div style={{ height }}>{mounted ? <ResponsiveContainer width="100%" height="100%" minWidth={0}>{children as React.ReactElement}</ResponsiveContainer> : null}</div>;
}

export function BarSeries({
  data,
  xKey,
  yKey,
  unit,
  height = 200,
  color = "#e4e4e7",
  emptyText = "No recorded data in this range yet.",
}: {
  data: object[];
  xKey: string;
  yKey: string;
  unit?: string;
  height?: number;
  color?: string;
  emptyText?: string;
}) {
  const has = data.some((d) => Number((d as Record<string, unknown>)[yKey]) > 0);
  if (!has) return <Empty title="No data">{emptyText}</Empty>;
  return (
    <Box height={height}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
        <CartesianGrid stroke="#27272a" vertical={false} />
        <XAxis dataKey={xKey} {...AXIS} interval="preserveStartEnd" minTickGap={16} />
        <YAxis {...AXIS} allowDecimals={false} />
        <Tooltip {...TT} formatter={(v) => [`${v}${unit ? " " + unit : ""}`, yKey]} />
        <Bar dataKey={yKey} fill={color} radius={0} isAnimationActive={false} maxBarSize={36} />
      </BarChart>
    </Box>
  );
}

export function LineSeries({
  data,
  xKey = "t",
  yKey = "v",
  unit,
  height = 180,
  color = "#38bdf8",
  timeFormat = "time",
  refY,
  refLabel,
  domain,
  emptyText = "No recorded data in this range yet. Enable monitoring to start collecting.",
}: {
  data: { t: number; v: number | null }[];
  xKey?: string;
  yKey?: string;
  unit?: string;
  height?: number;
  color?: string;
  timeFormat?: "time" | "day" | "datetime";
  refY?: number;
  refLabel?: string;
  domain?: [number | "auto" | "dataMin", number | "auto" | "dataMax"];
  emptyText?: string;
}) {
  const has = data.some((d) => d.v !== null);
  if (!has) return <Empty title="No data">{emptyText}</Empty>;
  const fmt = (t: number) => {
    const d = new Date(t);
    if (timeFormat === "day") return d.toLocaleDateString([], { month: "short", day: "numeric" });
    if (timeFormat === "datetime") return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };
  return (
    <Box height={height}>
      <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid stroke="#27272a" vertical={false} />
        <XAxis dataKey={xKey} type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={fmt} {...AXIS} minTickGap={36} />
        <YAxis {...AXIS} domain={domain ?? ["auto", "auto"]} />
        <Tooltip {...TT} labelFormatter={(t) => fmt(Number(t))} formatter={(v) => [`${v}${unit ? " " + unit : ""}`, ""]} />
        {refY !== undefined && <ReferenceLine y={refY} stroke="#71717a" strokeDasharray="4 4" label={{ value: refLabel, fill: "#a1a1aa", fontSize: 10, position: "insideTopRight" }} />}
        <Line type="linear" dataKey={yKey} stroke={color} strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} />
      </LineChart>
    </Box>
  );
}
