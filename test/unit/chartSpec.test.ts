import { parse, View } from 'vega';
import { expressionInterpreter } from 'vega-interpreter';
import { compile, type TopLevelSpec } from 'vega-lite';
import { describe, expect, it } from 'vitest';
import {
  buildChartSpec,
  chartRows,
  durationExpr,
  durationTicks,
  fieldLabel,
  type ChartTheme,
} from '../../src/core/chartSpec';
import type { Series } from '../../src/core/protocol';

const theme: ChartTheme = {
  foreground: '#222222',
  muted: '#777777',
  grid: '#dddddd',
  line: '#1f77b4',
  accent: '#d18616',
  fontFamily: 'sans-serif',
  fontSize: 13,
};

const series: Series = {
  elapsed: Array.from({ length: 121 }, (_, i) => i * 60),
  sourceLength: 121,
  fields: [
    {
      name: 'heartRate',
      units: 'bpm',
      values: Array.from({ length: 121 }, (_, i) => 120 + (i % 10)),
      constant: false,
      defaultVisible: true,
    },
    {
      name: 'power',
      units: 'W',
      values: Array.from({ length: 121 }, (_, i) => (i === 5 ? null : 250)),
      constant: true,
      defaultVisible: false,
    },
    { name: 'grade', units: '', values: Array.from({ length: 121 }, () => 1), constant: true, defaultVisible: false },
  ],
};

/** Run the spec the way the webview does: Vega-Lite → Vega, expressions interpreted (CSP-safe). */
async function render(spec: TopLevelSpec): Promise<{ view: View; svg: string; warnings: string[] }> {
  const warnings: string[] = [];
  const logger = {
    level: () => logger,
    warn: (...args: unknown[]) => (warnings.push(args.join(' ')), logger),
    info: () => logger,
    debug: () => logger,
    error: (...args: unknown[]) => {
      throw new Error(args.join(' '));
    },
  };
  const compiled = compile(spec, { logger: logger }).spec;
  const runtime = parse(compiled, undefined, { ast: true });
  const view = new View(runtime, { renderer: 'none', expr: expressionInterpreter as never });
  await view.runAsync();
  return { view, svg: await view.toSVG(), warnings };
}

describe('chart data', () => {
  it('labels fields with units', () => {
    expect(fieldLabel({ name: 'heartRate', units: 'bpm' })).toBe('heartRate (bpm)');
    expect(fieldLabel({ name: 'grade', units: '' })).toBe('grade');
  });

  it('emits long-format rows for the selected fields only, skipping gaps', () => {
    const rows = chartRows(series, ['power']);
    expect(rows).toHaveLength(120);
    expect(rows[0]).toEqual({ t: 0, f: 'power (W)', v: 250 });
    expect(rows.some((row) => row.t === 300)).toBe(false);
    expect(chartRows(series, ['unknown'])).toEqual([]);
  });
});

describe('buildChartSpec', () => {
  it('compiles without warnings and renders with the CSP-safe interpreter', async () => {
    const spec = buildChartSpec(series, ['heartRate', 'power', 'grade'], { width: 600, rowHeight: 100, theme });
    const { svg, warnings } = await render(spec);
    expect(warnings).toEqual([]);
    // Facet headers in the requested order.
    const headers = ['heartRate (bpm)', 'power (W)', 'grade'].map((label) => svg.indexOf(`>${label}<`));
    expect(headers.every((index) => index > 0)).toBe(true);
    expect([...headers].sort((a, b) => a - b)).toEqual(headers);
    // Elapsed-time axis labels on whole durations (the data spans 2 hours).
    const ticks = [...svg.matchAll(/>(\d+(?::\d\d)+)</g)].map((match) => match[1]);
    // 600 px leave room for 7 labels, so ticks fall every 30 minutes.
    expect(ticks).toEqual(['0:00', '30:00', '1:00:00', '1:30:00', '2:00:00']);
  });

  it('annotates the mean of a selected time range', async () => {
    const spec = buildChartSpec(series, ['heartRate'], { width: 600, rowHeight: 100, theme });
    const { view } = await render(spec);
    const store = view.getState({ data: (name?: string) => !!name?.endsWith('brush_store'), signals: () => false })
      .data as Record<string, unknown>;
    const storeName = Object.keys(store)[0]!;
    // Select minutes 0–9: heart rate 120..129, mean 124.5.
    await view
      .data(storeName, [
        { unit: 'child__facet_row_0', fields: [{ field: 't', channel: 'x', type: 'R' }], values: [[0, 540]] },
      ])
      .runAsync();
    expect(await view.toSVG()).toContain('avg 124.5');
  });

  it('formats durations like the summary does', async () => {
    const values = [0, 59, 61, 3600, 3661, 36000];
    const spec: TopLevelSpec = {
      data: { values: values.map((v) => ({ v })) },
      transform: [{ calculate: durationExpr('datum.v'), as: 'label' }],
      mark: 'text',
      encoding: { text: { field: 'label' } },
    };
    const { view } = await render(spec);
    const rows = view.data('data_0') as { label: string }[];
    expect(rows.map((row) => row.label)).toEqual(['0:00', '0:59', '1:01', '1:00:00', '1:01:01', '10:00:00']);
  });
});

describe('durationTicks', () => {
  it('picks whole time units', () => {
    expect(durationTicks(7200, 8)).toEqual([0, 900, 1800, 2700, 3600, 4500, 5400, 6300, 7200]);
    expect(durationTicks(1106, 8)).toEqual([0, 300, 600, 900]);
    expect(durationTicks(45, 10)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45]);
    expect(durationTicks(0, 8)).toEqual([0]);
  });

  it('never exceeds the requested count by much, even for multi-day recordings', () => {
    for (const max of [59, 3599, 86_400, 5 * 86_400]) {
      expect(durationTicks(max, 8).length).toBeLessThanOrEqual(9);
    }
  });
});
