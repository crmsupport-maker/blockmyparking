import type { ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from '@/lib/utils';

export interface ChartDatum {
  label: string;
  value: number;
  color: string;
}

interface TooltipPayloadItem {
  name?: string | number;
  value?: string | number;
  color?: string;
  payload?: ChartDatum & Record<string, unknown>;
}

function ChartTooltip({
  active,
  payload,
  label,
  valueSuffix = '',
  seriesLabels,
}: {
  active?: boolean;
  payload?: readonly TooltipPayloadItem[];
  label?: string | number;
  valueSuffix?: string;
  seriesLabels?: Record<string, string>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="min-w-[132px] rounded-xl border border-ink/10 bg-white px-3 py-2.5 text-xs shadow-pop">
      {label !== undefined && label !== '' ? <p className="mb-1.5 font-bold text-ink">{label}</p> : null}
      <div className="space-y-1">
        {payload.map((item, index) => {
          const name = String(item.name ?? '');
          const displayName = seriesLabels?.[name] ?? item.payload?.label ?? name;
          return (
            <div key={`${name}-${index}`} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-ink-500">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: item.color ?? item.payload?.color ?? '#94A3B8' }}
                  aria-hidden
                />
                {displayName}
              </span>
              <span className="font-mono font-bold text-ink">
                {typeof item.value === 'number' ? item.value : String(item.value ?? '')}
                {valueSuffix}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Donut chart with a centred total and a colour-keyed legend below. */
export function DonutChart({
  data,
  height = 224,
  centerValue,
  centerLabel,
  emptyLabel = 'No data yet',
  legendClassName,
}: {
  data: ChartDatum[];
  height?: number;
  centerValue?: ReactNode;
  centerLabel?: string;
  emptyLabel?: string;
  legendClassName?: string;
}) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink/12 bg-paper/40 text-center"
        style={{ height }}
      >
        <p className="text-sm font-semibold text-ink-500">{emptyLabel}</p>
        <p className="mt-1 text-xs text-ink-400">Data will appear here as records are added.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="relative" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              innerRadius="62%"
              outerRadius="88%"
              paddingAngle={2}
              stroke="none"
              isAnimationActive={false}
            >
              {data.map((item) => (
                <Cell key={item.label} fill={item.color} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip valueSuffix=" bays" />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-[26px] font-extrabold leading-none tracking-tight text-ink">
            {centerValue ?? total}
          </span>
          {centerLabel ? (
            <span className="mt-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">{centerLabel}</span>
          ) : null}
        </div>
      </div>
      <ul className={cn('mt-4 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3', legendClassName)}>
        {data.map((item) => (
          <li key={item.label} className="flex items-center justify-between gap-2 text-[12px]">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-500">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[4px]" style={{ backgroundColor: item.color }} aria-hidden />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="font-mono font-bold text-ink">{item.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Vertical bar chart, coloured per datum. */
export function ColumnChart({ data, height = 232, emptyLabel = 'No data yet' }: { data: ChartDatum[]; height?: number; emptyLabel?: string }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink/12 bg-paper/40 text-center"
        style={{ height }}
      >
        <p className="text-sm font-semibold text-ink-500">{emptyLabel}</p>
        <p className="mt-1 text-xs text-ink-400">Data will appear here as records are added.</p>
      </div>
    );
  }
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 6, left: -22, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="rgba(11,18,32,0.07)" strokeDasharray="4 4" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            interval={0}
            tick={{ fontSize: 10.5, fill: '#55637a', fontWeight: 600 }}
          />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8492a6' }} />
          <Tooltip cursor={{ fill: 'rgba(11,18,32,0.04)' }} content={<ChartTooltip />} />
          <Bar dataKey="value" name="Count" radius={[8, 8, 2, 2]} maxBarSize={46} isAnimationActive={false}>
            {data.map((item) => (
              <Cell key={item.label} fill={item.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface TrendSeries {
  key: string;
  label: string;
  color: string;
}

export type TrendRow = { label: string } & Record<string, string | number>;

/** Multi-series area chart for time-based activity. */
export function TrendChart({
  data,
  series,
  height = 240,
  emptyLabel = 'No activity yet',
}: {
  data: TrendRow[];
  series: TrendSeries[];
  height?: number;
  emptyLabel?: string;
}) {
  const total = data.reduce(
    (sum, row) => sum + series.reduce((inner, s) => inner + (typeof row[s.key] === 'number' ? (row[s.key] as number) : 0), 0),
    0,
  );
  if (total === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink/12 bg-paper/40 text-center"
        style={{ height }}
      >
        <p className="text-sm font-semibold text-ink-500">{emptyLabel}</p>
        <p className="mt-1 text-xs text-ink-400">Activity from recent requests will be plotted here.</p>
      </div>
    );
  }
  const labels = Object.fromEntries(series.map((s) => [s.key, s.label]));
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-ink-500">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
            {s.label}
          </span>
        ))}
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`bmp-grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0.01} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke="rgba(11,18,32,0.07)" strokeDasharray="4 4" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#55637a', fontWeight: 600 }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8492a6' }} />
            <Tooltip content={<ChartTooltip seriesLabels={labels} />} />
            {series.map((s) => (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2.4}
                fill={`url(#bmp-grad-${s.key})`}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0 }}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
