// Single-hue charts (one validated colour per theme, no dual axes), each with a
// hover tooltip and a table view so no value depends on the chart alone.

import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, InfoTip, Table, Td, Th } from '@/components/ui';
import { cn } from '@/lib/utils';

const AXIS = { stroke: 'var(--viz-axis)', tick: { fill: 'var(--viz-ink-2)', fontSize: 12 }, tickLine: false } as const;

export function ChartCard({ title, definition, rows, columns, children, className, empty }: {
  title: string; definition?: ReactNode; rows: (string | number)[][]; columns: string[]; children: ReactNode; className?: string; empty?: boolean;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <h3 className="flex items-center gap-1 text-[15px] font-semibold leading-tight">{title}{definition && <InfoTip>{definition}</InfoTip>}</h3>
        <div className="inline-flex shrink-0 rounded-md border border-line p-0.5 text-xs" role="group" aria-label={`${title} view`}>
          {(['chart', 'table'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn('rounded px-2 py-0.5 capitalize', view === v ? 'bg-surface-2 font-medium' : 'text-muted hover:text-fg')}>{v}</button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="flex-1">
        {empty ? <p className="py-10 text-center text-sm text-muted">No data for this selection.</p> : view === 'chart' ? children : (
          <div className="max-h-72 overflow-auto">
            <Table>
              <thead><tr>{columns.map((c, i) => <Th key={c} className={i ? 'text-right' : ''}>{c}</Th>)}</tr></thead>
              <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <Td key={j} className={j ? 'text-right tabular' : ''}>{v}</Td>)}</tr>)}</tbody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function TipBox({ active, payload, label, format, name }: { active?: boolean; payload?: { value: number | null; payload: Record<string, unknown> }[]; label?: string; format: (v: number) => string; name: string }) {
  if (!active || !payload?.length || payload[0].value === null || payload[0].value === undefined) return null;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="text-sm font-semibold tabular">{format(payload[0].value)}</p>
      <p className="text-muted">{name} · {String(payload[0].payload.label ?? label)}</p>
    </div>
  );
}

/** Columns over an ordered axis (months, age buckets). The last value is labelled. */
export function ColumnChart({ data, name, format = (v) => String(v), height = 220, labelAll }: { data: { label: string; value: number | null }[]; name: string; format?: (v: number) => string; height?: number; labelAll?: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 22, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
        <XAxis dataKey="label" {...AXIS} interval={0} />
        <YAxis {...AXIS} axisLine={false} allowDecimals={false} width={44} />
        <Tooltip cursor={{ fill: 'var(--viz-grid)', opacity: 0.5 }} content={<TipBox format={format} name={name} />} />
        <Bar dataKey="value" name={name} fill="var(--viz-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
          <LabelList dataKey="value" position="top" fill="var(--text)" fontSize={12} formatter={(v: unknown) => (v === null || v === undefined ? '' : format(Number(v)))}
            content={labelAll ? undefined : ((p: { index?: number; x?: number | string; y?: number | string; width?: number | string; value?: unknown }) =>
              p.index === data.length - 1 && p.value !== null && p.value !== undefined
                ? <text x={Number(p.x) + Number(p.width) / 2} y={Number(p.y) - 6} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--text)">{format(Number(p.value))}</text>
                : null) as never}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Ranked horizontal bars (largest first), value at the tip. */
export function RankedBars({ data, name, format = (v) => String(v), max = 8 }: { data: { label: string; value: number }[]; name: string; format?: (v: number) => string; max?: number }) {
  const rows = [...data].sort((a, b) => b.value - a.value).slice(0, max);
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, rows.length * 34 + 20)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 40, left: 0, bottom: 4 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="label" {...AXIS} axisLine={false} width={170} tick={{ fill: 'var(--text)', fontSize: 12 }} />
        <Tooltip cursor={{ fill: 'var(--viz-grid)', opacity: 0.5 }} content={<TipBox format={format} name={name} />} />
        <Bar dataKey="value" name={name} fill="var(--viz-1)" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
          <LabelList dataKey="value" position="right" fill="var(--text)" fontSize={12} formatter={(v: unknown) => format(Number(v))} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** A 2px line over months, values 0-1 shown as %, end value labelled. */
export function TrendLine({ data, name, format, domain = [0, 1], height = 200 }: { data: { label: string; value: number | null }[]; name: string; format: (v: number) => string; domain?: [number, number]; height?: number }) {
  const lastIdx = data.reduce((acc, d, i) => (d.value !== null ? i : acc), -1);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 18, right: 28, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
        <XAxis dataKey="label" {...AXIS} interval={0} />
        <YAxis {...AXIS} axisLine={false} domain={domain} tickFormatter={(v) => format(Number(v))} width={52} />
        <Tooltip cursor={{ stroke: 'var(--viz-axis)', strokeWidth: 1 }} content={<TipBox format={format} name={name} />} />
        <Line type="linear" dataKey="value" name={name} stroke="var(--viz-1)" strokeWidth={2} connectNulls isAnimationActive={false}
          dot={{ r: 4, fill: 'var(--viz-1)', stroke: 'var(--surface)', strokeWidth: 2 }} activeDot={{ r: 5, fill: 'var(--viz-1)', stroke: 'var(--surface)', strokeWidth: 2 }}>
          <LabelList dataKey="value" content={((p: { index?: number; x?: number | string; y?: number | string; value?: unknown }) =>
            p.index === lastIdx && p.value !== null && p.value !== undefined
              ? <text x={Number(p.x)} y={Number(p.y) - 10} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--text)">{format(Number(p.value))}</text>
              : null) as never} />
        </Line>
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Thin meter rows for shares (root causes, priorities). */
export function MeterList({ rows }: { rows: { label: string; value: number; total: number; note?: string }[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm">
          <span className="truncate">{r.label}</span>
          <span className="text-right tabular text-muted">{r.value}{r.note ? ` · ${r.note}` : ''}</span>
          <span className="col-span-2 h-2 rounded-full bg-surface-2" aria-hidden>
            <span className="block h-2 rounded-full bg-[var(--viz-1)]" style={{ width: `${r.total ? Math.max(2, (r.value / r.total) * 100) : 0}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
