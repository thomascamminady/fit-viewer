import embed, { type Result } from 'vega-embed';
import { expressionInterpreter } from 'vega-interpreter';
import { buildChartSpec, fieldLabel, type ChartTheme } from '../core/chartSpec';
import { formatCount } from '../core/format';
import type { Series } from '../core/protocol';
import { cssVar, debounce, el } from './dom';
import type { View } from './view';

const ROW_HEIGHT = 110;
/** Space taken by the y-axis and padding next to each plot. */
const AXIS_ALLOWANCE = 72;

function readTheme(): ChartTheme {
  return {
    foreground: cssVar('--vscode-editor-foreground', '#333333'),
    muted: cssVar('--vscode-descriptionForeground', '#717171'),
    grid: cssVar('--vscode-editorWidget-border', 'rgba(128, 128, 128, 0.35)'),
    line: cssVar('--vscode-charts-blue', '#1f77b4'),
    accent: cssVar('--vscode-charts-orange', '#d18616'),
    fontFamily: cssVar('--vscode-font-family', 'sans-serif'),
    fontSize: Number.parseFloat(cssVar('--vscode-font-size', '13')) || 13,
  };
}

export class ChartView implements View {
  private chart: HTMLElement | undefined;
  private result: Result | undefined;
  private renderToken = 0;
  private lastWidth = 0;
  private readonly observers: { disconnect(): void }[] = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly series: Series | null,
    /** Per-field visibility chosen by the user; falls back to `defaultVisible`. */
    private readonly overrides: Record<string, boolean>,
    private readonly onOverridesChange: (overrides: Record<string, boolean>) => void,
  ) {}

  get available(): boolean {
    return this.series !== null;
  }

  readonly unavailableReason = 'This file has no numeric record data over time.';

  async show(): Promise<void> {
    if (!this.chart) {
      this.build();
    }
    const width = this.chart!.clientWidth;
    if (!this.result || Math.abs(width - this.lastWidth) > 8) {
      await this.render();
    }
  }

  private selectedFields(): string[] {
    return (this.series?.fields ?? [])
      .filter((field) => this.overrides[field.name] ?? field.defaultVisible)
      .map((field) => field.name);
  }

  private build(): void {
    const series = this.series!;
    const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Fields to plot' });
    for (const field of series.fields) {
      const chip = el(
        'button',
        {
          class: field.constant ? 'chip constant' : 'chip',
          type: 'button',
          'aria-pressed': String(this.overrides[field.name] ?? field.defaultVisible),
          title: field.constant ? `${fieldLabel(field)}: constant value` : fieldLabel(field),
        },
        field.name,
      );
      chip.addEventListener('click', () => {
        const visible = chip.getAttribute('aria-pressed') !== 'true';
        chip.setAttribute('aria-pressed', String(visible));
        this.overrides[field.name] = visible;
        this.onOverridesChange(this.overrides);
        void this.render();
      });
      chips.append(chip);
    }

    const reset = el('button', { class: 'link-button', type: 'button' }, 'Reset');
    reset.addEventListener('click', () => {
      for (const key of Object.keys(this.overrides)) {
        delete this.overrides[key];
      }
      this.onOverridesChange(this.overrides);
      chips.querySelectorAll('button').forEach((button, i) => {
        button.setAttribute('aria-pressed', String(series.fields[i]!.defaultVisible));
      });
      void this.render();
    });

    const downsampled =
      series.sourceLength > series.elapsed.length
        ? ` Showing ${formatCount(series.elapsed.length)} averaged points of ${formatCount(series.sourceLength)} records.`
        : '';
    const hint = el(
      'p',
      { class: 'hint' },
      `Drag across a chart to select a time range and see its average; double-click to clear.${downsampled}`,
    );

    this.chart = el('div', { class: 'chart' });
    this.container.replaceChildren(el('div', { class: 'chart-toolbar' }, chips, reset), hint, this.chart);

    const rerender = debounce(() => {
      if (!this.container.hidden && this.chart && Math.abs(this.chart.clientWidth - this.lastWidth) > 8) {
        void this.render();
      }
    }, 150);
    const resizeObserver = new ResizeObserver(rerender);
    resizeObserver.observe(this.chart);
    // VS Code swaps the theme by changing body classes and CSS variables.
    const themeObserver = new MutationObserver(debounce(() => void this.render(), 50));
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    this.observers.push(resizeObserver, themeObserver);
  }

  private async render(): Promise<void> {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) {
      return;
    }
    const token = ++this.renderToken;
    this.result?.finalize();
    this.result = undefined;

    const fields = this.selectedFields();
    if (fields.length === 0) {
      chart.replaceChildren(el('p', { class: 'empty' }, 'Select at least one field above.'));
      return;
    }

    this.lastWidth = chart.clientWidth;
    const spec = buildChartSpec(series, fields, {
      width: Math.max(200, this.lastWidth - AXIS_ALLOWANCE),
      rowHeight: ROW_HEIGHT,
      theme: readTheme(),
    });
    const target = el('div');
    chart.replaceChildren(target);
    const result = await embed(target, spec, {
      renderer: 'canvas',
      actions: false,
      // Interpret Vega expressions instead of compiling them with `new Function`, so the
      // webview's Content-Security-Policy does not need 'unsafe-eval'.
      ast: true,
      expr: expressionInterpreter,
    });
    if (token === this.renderToken) {
      this.result = result;
    } else {
      result.finalize();
    }
  }

  dispose(): void {
    this.renderToken++;
    this.observers.forEach((observer) => observer.disconnect());
    this.result?.finalize();
    this.result = undefined;
  }
}
