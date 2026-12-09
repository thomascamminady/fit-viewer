import type { TopLevelSpec } from 'vega-lite';
import type { Series, SeriesField } from './protocol';

export interface ChartTheme {
  foreground: string;
  muted: string;
  grid: string;
  line: string;
  accent: string;
  fontFamily: string;
  fontSize: number;
}

export interface ChartOptions {
  /** Plot width in pixels (without axis labels). */
  width: number;
  /** Height of each field's row in pixels. */
  rowHeight: number;
  theme: ChartTheme;
}

/** Row label used in the chart, e.g. `heartRate (bpm)`. */
export function fieldLabel(field: Pick<SeriesField, 'name' | 'units'>): string {
  return field.units ? `${field.name} (${field.units})` : field.name;
}

/** Long-format rows `{ t, f, v }` for the selected fields; missing values are skipped. */
export function chartRows(series: Series, fieldNames: readonly string[]): { t: number; f: string; v: number }[] {
  const rows: { t: number; f: string; v: number }[] = [];
  for (const name of fieldNames) {
    const field = series.fields.find((candidate) => candidate.name === name);
    if (!field) {
      continue;
    }
    const label = fieldLabel(field);
    field.values.forEach((v, i) => {
      if (v !== null) {
        rows.push({ t: series.elapsed[i]!, f: label, v });
      }
    });
  }
  return rows;
}

/** Vega expression that renders a number of seconds as `h:mm:ss` / `m:ss`. */
export function durationExpr(value: string): string {
  const pad2 = (expr: string) => `(${expr} < 10 ? '0' : '') + ${expr}`;
  const h = `floor(${value} / 3600)`;
  const m = `floor((${value} % 3600) / 60)`;
  const s = `floor(${value} % 60)`;
  return `${h} > 0 ? ${h} + ':' + ${pad2(m)} + ':' + ${pad2(s)} : ${m} + ':' + ${pad2(s)}`;
}

const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];

/** Tick positions on whole time units (e.g. every 5 min) for an axis from 0 to `maxSeconds`. */
export function durationTicks(maxSeconds: number, maxTicks: number): number[] {
  if (!(maxSeconds > 0)) {
    return [0];
  }
  const step =
    TICK_STEPS.find((candidate) => maxSeconds / candidate <= Math.max(1, maxTicks)) ??
    Math.ceil(maxSeconds / maxTicks / 86400) * 86400;
  const ticks: number[] = [];
  for (let t = 0; t <= maxSeconds; t += step) {
    ticks.push(t);
  }
  return ticks;
}

/**
 * One row per field, all sharing the elapsed-time axis. Dragging across any row selects a time
 * range in every row and annotates each with its mean over the selection; hovering shows the
 * value at that moment in all rows.
 */
export function buildChartSpec(series: Series, fieldNames: readonly string[], options: ChartOptions): TopLevelSpec {
  const { theme } = options;
  const labels = fieldNames
    .map((name) => series.fields.find((field) => field.name === name))
    .filter((field): field is SeriesField => field !== undefined)
    .map(fieldLabel);

  const width = Math.max(200, Math.round(options.width));
  const end = series.elapsed[series.elapsed.length - 1] ?? 0;
  const x = {
    field: 't',
    type: 'quantitative' as const,
    title: 'Elapsed time',
    scale: { domain: [0, Math.max(end, 1)], nice: false, zero: false },
    axis: {
      values: durationTicks(end, Math.floor(width / 80)),
      labelExpr: durationExpr('datum.value'),
      labelFlush: true,
    },
  };
  const y = {
    field: 'v',
    type: 'quantitative' as const,
    title: null,
    scale: { zero: false, nice: true },
    axis: { tickCount: 4, minExtent: 44, maxExtent: 44 },
  };

  return {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    background: 'transparent',
    padding: { left: 4, right: 12, top: 4, bottom: 4 },
    data: { values: chartRows(series, fieldNames) },
    config: {
      font: theme.fontFamily,
      view: { stroke: null },
      axis: {
        labelColor: theme.muted,
        titleColor: theme.muted,
        tickColor: theme.grid,
        domainColor: theme.grid,
        gridColor: theme.grid,
        gridDash: [2, 4],
        labelFontSize: theme.fontSize - 2,
        titleFontSize: theme.fontSize - 1,
        titleFontWeight: 'normal',
      },
      header: {
        labelColor: theme.foreground,
        labelFontSize: theme.fontSize,
        labelFontWeight: 600,
      },
      text: { color: theme.foreground },
    },
    facet: {
      row: {
        field: 'f',
        type: 'nominal',
        sort: labels,
        title: null,
        header: { labelAngle: 0, labelOrient: 'top', labelAnchor: 'start', labelPadding: 4 },
      },
    },
    spacing: 14,
    resolve: { scale: { y: 'independent' } },
    spec: {
      width,
      height: options.rowHeight,
      layer: [
        {
          // Faint full-range line; also hosts the brush.
          params: [{ name: 'brush', select: { type: 'interval', encodings: ['x'] } }],
          mark: { type: 'line', color: theme.line, opacity: 0.3, strokeWidth: 1 },
          encoding: { x, y },
        },
        {
          // Invisible points that capture the hover position ("nearest" needs point marks).
          params: [
            {
              name: 'hover',
              select: { type: 'point', encodings: ['x'], nearest: true, on: 'pointermove', clear: 'pointerout' },
            },
          ],
          mark: { type: 'point', opacity: 0 },
          encoding: { x, y },
        },
        {
          // The selected range (everything when nothing is selected) at full strength.
          transform: [{ filter: { param: 'brush' } }],
          mark: { type: 'line', color: theme.line, strokeWidth: 1.25 },
          encoding: { x, y },
        },
        {
          // Mean over the selection: dashed rule plus label.
          transform: [
            { filter: { param: 'brush', empty: false } },
            {
              aggregate: [
                { op: 'mean', field: 'v', as: 'mean' },
                { op: 'min', field: 't', as: 't0' },
                { op: 'max', field: 't', as: 't1' },
              ],
            },
            { calculate: "'avg ' + format(datum.mean, '.4~r')", as: 'label' },
            { calculate: '(datum.t0 + datum.t1) / 2', as: 'tm' },
          ],
          layer: [
            {
              mark: { type: 'rule', color: theme.accent, strokeDash: [4, 3], strokeWidth: 1.5 },
              encoding: {
                x: { field: 't0', type: 'quantitative' },
                x2: { field: 't1' },
                y: { field: 'mean', type: 'quantitative' },
              },
            },
            {
              mark: { type: 'text', color: theme.accent, dy: -8, fontWeight: 600 },
              encoding: {
                x: { field: 'tm', type: 'quantitative' },
                y: { field: 'mean', type: 'quantitative' },
                text: { field: 'label', type: 'nominal' },
              },
            },
          ],
        },
        {
          // Hover readout: a point and the value at the hovered time.
          transform: [
            { filter: { param: 'hover', empty: false } },
            { calculate: "format(datum.v, '.4~r')", as: 'label' },
          ],
          layer: [
            { mark: { type: 'rule', color: theme.muted, strokeWidth: 1, opacity: 0.6 }, encoding: { x } },
            { mark: { type: 'point', filled: true, size: 36, color: theme.accent }, encoding: { x, y } },
            {
              mark: { type: 'text', align: 'left', dx: 6, dy: -8, fontWeight: 600, color: theme.foreground },
              encoding: { x, y, text: { field: 'label', type: 'nominal' } },
            },
          ],
        },
      ],
    },
  };
}
