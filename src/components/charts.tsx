"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatRupiah } from "@/lib/money";

export type Point = { label: string; value: number };

export const CHART_COLORS = {
  green: "#0C7D6C",
  teal: "#36B9AE",
  blue: "#176B87",
  navy: "#123B50",
  warn: "#E9A23B",
  danger: "#DC5B5B",
  info: "#358DC1",
  grid: "#E5EDF0",
  axis: "#5F7382",
};

const axisStyle = { fontSize: 11, fill: CHART_COLORS.axis };
const tooltipStyle = {
  borderRadius: 12,
  border: `1px solid ${CHART_COLORS.grid}`,
  boxShadow: "0 12px 28px -12px rgba(18,59,80,0.22)",
  fontSize: 12,
  padding: "8px 10px",
};

const num = (v: unknown) => Number(v ?? 0);

const compact = (v: number) =>
  v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)} jt` : v >= 1_000 ? `${Math.round(v / 1_000)} rb` : `${v}`;

/** Pendapatan bulanan — area chart dengan gradien halus. */
export function RevenueChart({ data }: { data: Point[] }) {
  const hasData = data.some((d) => d.value > 0);
  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART_COLORS.green} stopOpacity={0.28} />
              <stop offset="100%" stopColor={CHART_COLORS.green} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={{ stroke: CHART_COLORS.grid }} />
          <YAxis tick={axisStyle} tickLine={false} axisLine={false} tickFormatter={compact} width={56} />
          <Tooltip
            contentStyle={tooltipStyle}
            labelStyle={{ color: CHART_COLORS.navy, fontWeight: 600, marginBottom: 2 }}
            formatter={(v: unknown) => [formatRupiah(num(v)), "Penerimaan"]}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={CHART_COLORS.green}
            strokeWidth={2.4}
            fill="url(#revenueFill)"
            dot={hasData ? { r: 3, fill: "#fff", stroke: CHART_COLORS.green, strokeWidth: 2 } : false}
            activeDot={{ r: 4.5, strokeWidth: 2, stroke: "#fff", fill: CHART_COLORS.green }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Konsumsi air bulanan (m3). */
export function ConsumptionChart({ data }: { data: Point[] }) {
  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={{ stroke: CHART_COLORS.grid }} />
          <YAxis tick={axisStyle} tickLine={false} axisLine={false} width={56} tickFormatter={compact} />
          <Tooltip
            contentStyle={tooltipStyle}
            labelStyle={{ color: CHART_COLORS.navy, fontWeight: 600, marginBottom: 2 }}
            formatter={(v: unknown) => [`${num(v).toLocaleString("id-ID")} m³`, "Pemakaian"]}
            cursor={{ fill: "rgba(23,107,135,0.06)" }}
          />
          <Bar dataKey="value" fill={CHART_COLORS.blue} radius={[6, 6, 0, 0]} maxBarSize={38} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Komposisi status tagihan. */
export function StatusDonut({
  data,
}: {
  data: { label: string; value: number; color: string }[];
}) {
  const total = data.reduce((a, b) => a + b.value, 0);
  return (
    <div className="relative h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            innerRadius="62%"
            outerRadius="88%"
            paddingAngle={2}
            stroke="#fff"
            strokeWidth={2}
          >
            {data.map((d) => (
              <Cell key={d.label} fill={d.color} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v: unknown, n: unknown) => [`${num(v)} tagihan`, String(n)]}
          />
          <Legend
            verticalAlign="bottom"
            height={28}
            iconType="circle"
            iconSize={7}
            formatter={(value) => <span style={{ fontSize: 11, color: CHART_COLORS.axis }}>{value}</span>}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-x-0 top-[38%] -translate-y-1/2 text-center">
        <p className="tabular text-xl font-semibold text-ink-950">{total.toLocaleString("id-ID")}</p>
        <p className="text-[10px] tracking-wide text-[var(--muted)] uppercase">Tagihan</p>
      </div>
    </div>
  );
}

/** Pertumbuhan pelanggan kumulatif. */
export function GrowthChart({ data }: { data: Point[] }) {
  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={{ stroke: CHART_COLORS.grid }} />
          <YAxis tick={axisStyle} tickLine={false} axisLine={false} width={52} allowDecimals={false} />
          <Tooltip
            contentStyle={tooltipStyle}
            labelStyle={{ color: CHART_COLORS.navy, fontWeight: 600, marginBottom: 2 }}
            formatter={(v: unknown) => [`${num(v)} pelanggan`, "Total"]}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke={CHART_COLORS.teal}
            strokeWidth={2.4}
            dot={{ r: 3, fill: "#fff", stroke: CHART_COLORS.teal, strokeWidth: 2 }}
            activeDot={{ r: 4.5, strokeWidth: 2, stroke: "#fff", fill: CHART_COLORS.teal }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
