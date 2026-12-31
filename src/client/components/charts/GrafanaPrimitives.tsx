// =============================================================================
// FULCRUM-INDIA 3.0 — Grafana-Grade Interactive SVG Telemetry Components
// Zero external bundle bloat; crisp Dark (#0B0F19) & Light (#FFFFFF) theming,
// monospace numeric telemetry, threshold color ramps, and interactive tooltips.
// =============================================================================

import React, { useState } from "react";
import { cn } from "../ui/primitives";

export function GrafanaPanel({
  title,
  subtitle,
  badge,
  accent = "bg-indigo-500",
  actions,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  accent?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card text-card-foreground shadow-sm overflow-hidden flex flex-col",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-muted/25 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={cn("h-2 w-2 rounded-full shrink-0", accent)} />
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground truncate">{title}</h3>
            {badge}
          </div>
          {subtitle && <p className="mt-0.5 text-[11px] text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-1.5">{actions}</div>}
      </div>
      <div className="p-4 flex-1">{children}</div>
    </div>
  );
}

// ── Precision 180° Grafana Semi-Circular Threshold Gauge ──
export function SemiGaugeCard({
  label,
  value,
  sublabel,
  goodThreshold = 75,
  warnThreshold = 45,
  showTarget = true,
}: {
  label: string;
  value: number;
  sublabel: string;
  goodThreshold?: number;
  warnThreshold?: number;
  showTarget?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const r = 42;
  const cx = 56;
  const cy = 54;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - clamped / 100);

  const color =
    clamped >= goodThreshold
      ? { stroke: "#10B981", text: "text-emerald-600 dark:text-emerald-400", dot: "bg-emerald-500" }
      : clamped >= warnThreshold
        ? { stroke: "#F59E0B", text: "text-amber-600 dark:text-amber-400", dot: "bg-amber-500" }
        : { stroke: "#F43F5E", text: "text-rose-600 dark:text-rose-400", dot: "bg-rose-500" };

  return (
    <div className="rounded-2xl border border-border bg-card p-3 sm:p-3.5 shadow-sm flex flex-col items-center text-center hover:border-primary/40 transition-colors h-full">
      <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", color.dot)} />
        <span>{label}</span>
      </div>
      <div className="relative mt-1 w-28 h-[66px]">
        <svg viewBox="0 0 112 62" className="w-full h-full overflow-visible">
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="currentColor"
            className="text-muted/60"
            strokeWidth="9"
            strokeLinecap="round"
          />
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke={color.stroke}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={dashOffset}
            style={{ transition: "stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)" }}
          />
        </svg>
        <div className={cn("absolute inset-x-0 bottom-0 font-mono text-xl font-black leading-none", color.text)}>
          {clamped}%
        </div>
      </div>
      <div className="mt-1.5 text-[11px] font-medium leading-snug text-muted-foreground line-clamp-2 max-w-full">{sublabel}</div>
      {showTarget && (
        <div className="mt-0.5 text-[10px] font-mono text-muted-foreground/75">
          Target ≥{goodThreshold}%
        </div>
      )}
    </div>
  );
}

// ── Grafana Interactive Multi-Series Time-Series Chart (Stacked Bars + Lines) ──
export interface TimeSeriesSpec {
  key: string;
  label: string;
  color: string;
}

export function MultiSeriesTimeChart({
  data,
  series,
  mode = "stacked-bar",
}: {
  data: Array<{ label: string; values: Record<string, number> }>;
  series: TimeSeriesSpec[];
  mode?: "stacked-bar" | "area-line";
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 230;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(
    4,
    ...data.map((d) =>
      mode === "stacked-bar"
        ? series.reduce((acc, s) => acc + (d.values[s.key] || 0), 0)
        : Math.max(...series.map((s) => d.values[s.key] || 0))
    )
  );
  const yMax = Math.ceil(maxVal * 1.15);
  const gridSteps = [0, 0.25, 0.5, 0.75, 1];
  const n = Math.max(1, data.length);
  const xStep = plotW / n;

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="space-y-3">
      {/* Live Hover Legend Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {series.map((s) => {
            const total = data.reduce((sum, d) => sum + (d.values[s.key] || 0), 0);
            const activeVal = hovered ? hovered.values[s.key] || 0 : total;
            return (
              <div key={s.key} className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                <span className="text-muted-foreground font-medium">{s.label}:</span>
                <span className="font-mono font-bold text-foreground">{activeVal}</span>
              </div>
            );
          })}
        </div>
        <div className="font-mono text-[11px] text-muted-foreground">
          {hovered ? `Bucket: ${hovered.label}` : "Hover chart for bucket breakdown"}
        </div>
      </div>

      {/* Responsive SVG Plot */}
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[460px] h-auto select-none">
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.34" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.02" />
              </linearGradient>
            ))}
          </defs>

          {/* Horizontal Grafana Gridlines */}
          {gridSteps.map((ratio) => {
            const y = padT + plotH * (1 - ratio);
            const labelVal = Math.round(yMax * ratio);
            return (
              <g key={ratio}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  className="text-border"
                  strokeDasharray={ratio === 0 ? undefined : "3 4"}
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-muted-foreground font-mono text-[10px]"
                >
                  {labelVal}
                </text>
              </g>
            );
          })}

          {/* Hover Vertical Crosshair Band */}
          {hoverIdx !== null && (
            <rect
              x={padL + hoverIdx * xStep}
              y={padT}
              width={xStep}
              height={plotH}
              className="fill-primary/[0.08]"
              rx="4"
            />
          )}

          {/* Stacked Bar Mode */}
          {mode === "stacked-bar" &&
            data.map((d, idx) => {
              const barW = Math.min(34, Math.max(10, xStep * 0.56));
              const x = padL + idx * xStep + (xStep - barW) / 2;
              let runningY = padT + plotH;

              return (
                <g key={d.label}>
                  {series.map((s) => {
                    const val = d.values[s.key] || 0;
                    if (val <= 0) return null;
                    const barH = (val / yMax) * plotH;
                    runningY -= barH;
                    return (
                      <rect
                        key={s.key}
                        x={x}
                        y={runningY}
                        width={barW}
                        height={Math.max(2, barH)}
                        fill={s.color}
                        rx="2"
                        opacity={hoverIdx === null || hoverIdx === idx ? 0.92 : 0.45}
                      />
                    );
                  })}
                </g>
              );
            })}

          {/* Area + Line Mode */}
          {mode === "area-line" &&
            series.map((s) => {
              const pts = data.map((d, idx) => {
                const x = padL + idx * xStep + xStep / 2;
                const y = padT + plotH - ((d.values[s.key] || 0) / yMax) * plotH;
                return { x, y, val: d.values[s.key] || 0 };
              });
              const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
              const areaPath =
                pts.length > 0
                  ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
                  : "";

              return (
                <g key={s.key}>
                  {areaPath && <path d={areaPath} fill={`url(#grad-${s.key})`} />}
                  {linePath && <path d={linePath} fill="none" stroke={s.color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />}
                  {pts.map((p, idx) => (
                    <circle
                      key={idx}
                      cx={p.x}
                      cy={p.y}
                      r={hoverIdx === idx ? 4.5 : 2.8}
                      fill={s.color}
                      stroke="var(--background)"
                      strokeWidth="1.5"
                    />
                  ))}
                </g>
              );
            })}

          {/* X-Axis Labels + Invisible Hover Hit Zones */}
          {data.map((d, idx) => {
            const cx = padL + idx * xStep + xStep / 2;
            const showLabel = n <= 10 || idx % 2 === 0 || idx === n - 1;
            return (
              <g key={`x-${idx}`}>
                {showLabel && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    className={cn(
                      "font-mono text-[10px]",
                      hoverIdx === idx ? "fill-foreground font-bold" : "fill-muted-foreground"
                    )}
                  >
                    {d.label}
                  </text>
                )}
                <rect
                  x={padL + idx * xStep}
                  y={padT}
                  width={xStep}
                  height={plotH + padB}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// ── Conversion Funnel Chart ──
export function FunnelBarChart({
  steps,
  barColors = ["#6366F1", "#4F46E5", "#10B981", "#0EA5E9", "#8B5CF6", "#F59E0B"],
}: {
  steps: Array<{ step: string; count: number; pct: number }>;
  barColors?: string[];
}) {
  return (
    <div className="space-y-3">
      {steps.map((s, idx) => {
        const widthPct = Math.max(s.count > 0 ? 6 : 2, Math.min(100, s.pct));
        const color = barColors[idx % barColors.length];
        return (
          <div key={s.step} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-[10px] font-bold text-muted-foreground w-4">{idx + 1}.</span>
                <span className="font-semibold text-foreground truncate">{s.step}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 font-mono">
                <span className="font-black text-foreground">{s.count}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                  {s.pct}%
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted/70">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${widthPct}%`, backgroundColor: color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Vertical Histogram Chart (Profile Readiness / Consultation SLA Aging) ──
const TONE_HEX = {
  success: "#10B981",
  info: "#6366F1",
  warning: "#F59E0B",
  danger: "#F43F5E",
};

export function HistogramColumnChart({
  buckets,
  unit = "items",
}: {
  buckets: Array<{ label: string; count: number; tone: "success" | "info" | "warning" | "danger" }>;
  unit?: string;
}) {
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const total = buckets.reduce((a, b) => a + b.count, 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-3 items-end h-40 pt-5">
        {buckets.map((b) => {
          const hPct = Math.max(b.count > 0 ? 12 : 4, Math.round((b.count / max) * 100));
          const share = total > 0 ? Math.round((b.count / total) * 100) : 0;
          return (
            <div key={b.label} className="flex flex-col items-center h-full justify-end gap-1.5 group">
              <div className="font-mono text-xs font-black text-foreground">
                {b.count}
                <span className="ml-0.5 text-[10px] font-normal text-muted-foreground">({share}%)</span>
              </div>
              <div className="w-full flex-1 flex items-end">
                <div
                  className="w-full rounded-t-xl transition-all duration-500 group-hover:brightness-110"
                  style={{
                    height: `${hPct}%`,
                    backgroundColor: TONE_HEX[b.tone],
                    opacity: b.count > 0 ? 0.9 : 0.25,
                  }}
                  title={`${b.label}: ${b.count} ${unit}`}
                />
              </div>
              <div className="font-mono text-[11px] font-bold text-muted-foreground text-center">{b.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Donut Breakdown Chart with Interactive Center Readout ──
const DONUT_PALETTE = ["#6366F1", "#10B981", "#F59E0B", "#0EA5E9", "#8B5CF6", "#F43F5E", "#14B8A6", "#64748B"];

export function DonutBreakdownChart({
  items,
  centerLabel = "Total",
}: {
  items: Array<{ name: string; value: number }>;
  centerLabel?: string;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const top = items.slice(0, 7);
  const total = top.reduce((s, i) => s + i.value, 0);
  const r = 40;
  const circ = 2 * Math.PI * r;

  let cumulative = 0;
  const slices = top.map((item, idx) => {
    const frac = total > 0 ? item.value / total : 0;
    const len = frac * circ;
    const offset = -cumulative;
    cumulative += len;
    return { ...item, idx, color: DONUT_PALETTE[idx % DONUT_PALETTE.length], len, offset, pct: Math.round(frac * 100) };
  });

  const hovered = activeIdx !== null ? slices[activeIdx] : null;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative h-36 w-36 shrink-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" className="text-muted/60" strokeWidth="13" />
          {slices.map((s) => (
            <circle
              key={s.name}
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={activeIdx === s.idx ? 16 : 13}
              strokeDasharray={`${Math.max(0, s.len - 1)} ${circ}`}
              strokeDashoffset={s.offset}
              className="transition-all duration-200 cursor-pointer"
              onMouseEnter={() => setActiveIdx(s.idx)}
              onMouseLeave={() => setActiveIdx(null)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
          <div className="font-mono text-xl font-black text-foreground leading-none">
            {hovered ? hovered.value : total}
          </div>
          <div className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground line-clamp-1">
            {hovered ? `${hovered.pct}%` : centerLabel}
          </div>
        </div>
      </div>

      <div className="min-w-0 flex-1 w-full space-y-1.5">
        {slices.map((s) => (
          <div
            key={s.name}
            onMouseEnter={() => setActiveIdx(s.idx)}
            onMouseLeave={() => setActiveIdx(null)}
            className={cn(
              "flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors cursor-default",
              activeIdx === s.idx ? "bg-accent" : ""
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
              <span className="truncate text-foreground font-medium">{s.name}</span>
            </div>
            <div className="font-mono text-[11px] shrink-0">
              <strong className="text-foreground">{s.value}</strong>
              <span className="ml-1 text-muted-foreground">({s.pct}%)</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
