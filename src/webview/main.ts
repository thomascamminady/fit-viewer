import './styles.css';
import {
  VIEW_IDS,
  type ActivityModel,
  type HostMessage,
  type MapConfig,
  type ViewId,
  type WebviewMessage,
} from '../core/protocol';
import { ChartView } from './chartView';
import { DataView } from './dataView';
import { el } from './dom';
import { MapView } from './mapView';
import type { View } from './view';

interface PersistedState {
  view?: ViewId;
  fieldOverrides?: Record<string, boolean>;
}

const vscode = acquireVsCodeApi<PersistedState>();
const persisted: PersistedState = vscode.getState() ?? {};

function post(message: WebviewMessage): void {
  vscode.postMessage(message);
}

function persist(patch: Partial<PersistedState>): void {
  Object.assign(persisted, patch);
  vscode.setState(persisted);
}

// Surface webview failures in the extension's output channel (and to the integration tests).
window.addEventListener('error', (event) => {
  post({ type: 'log', level: 'error', message: `${event.message} (${event.filename}:${event.lineno})` });
});
window.addEventListener('unhandledrejection', (event) => {
  const reason: unknown = event.reason;
  post({
    type: 'log',
    level: 'error',
    message: `Unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`,
  });
});
document.addEventListener('securitypolicyviolation', (event) => {
  post({
    type: 'log',
    level: 'error',
    message: `Content-Security-Policy blocked ${event.blockedURI || 'inline code'} (${event.violatedDirective})`,
  });
});

const VIEW_LABELS: Record<ViewId, string> = { map: 'Map', chart: 'Chart', data: 'Data' };

class App {
  private views: Partial<Record<ViewId, View>> = {};
  private tabs: Partial<Record<ViewId, HTMLButtonElement>> = {};
  private panels: Partial<Record<ViewId, HTMLElement>> = {};
  private active: ViewId | undefined;

  constructor(private readonly root: HTMLElement) {}

  handle(message: HostMessage): void {
    switch (message.type) {
      case 'load':
        this.load(message.model, message.map);
        break;
      case 'error':
        this.showError(message.fileName, message.message, message.detail);
        break;
      case 'showView':
        void this.show(message.view);
        break;
    }
  }

  private reset(): void {
    Object.values(this.views).forEach((view) => view.dispose());
    this.views = {};
    this.tabs = {};
    this.panels = {};
    this.active = undefined;
    this.root.classList.remove('loading');
    this.root.removeAttribute('aria-busy');
  }

  private load(model: ActivityModel, map: MapConfig): void {
    const previous = this.active;
    this.reset();

    const panel = (id: ViewId) =>
      el('section', {
        class: `view view-${id}`,
        id: `view-${id}`,
        role: 'tabpanel',
        'aria-labelledby': `tab-${id}`,
        hidden: true,
      });
    this.panels = { map: panel('map'), chart: panel('chart'), data: panel('data') };
    this.views = {
      map: new MapView(this.panels.map!, model.track, model.laps, map),
      chart: new ChartView(this.panels.chart!, model.series, persisted.fieldOverrides ?? {}, (fieldOverrides) =>
        persist({ fieldOverrides }),
      ),
      data: new DataView(this.panels.data!, model.tables, post),
    };

    const tablist = el('nav', { class: 'tabs', role: 'tablist', 'aria-label': 'Views' });
    for (const id of VIEW_IDS) {
      const view = this.views[id]!;
      const tab = el(
        'button',
        {
          class: 'tab',
          id: `tab-${id}`,
          type: 'button',
          role: 'tab',
          'aria-controls': `view-${id}`,
          'aria-selected': 'false',
          tabindex: -1,
          disabled: !view.available,
          title: view.available ? undefined : view.unavailableReason,
        },
        VIEW_LABELS[id],
      );
      tab.addEventListener('click', () => void this.show(id));
      tab.addEventListener('keydown', (event) => this.onTabKey(event, id));
      this.tabs[id] = tab;
      tablist.append(tab);
    }

    const header = el(
      'header',
      { class: 'header' },
      el(
        'div',
        { class: 'heading' },
        el('h1', {}, model.title),
        model.subtitle ? el('span', { class: 'subtitle' }, model.subtitle) : null,
      ),
      model.summary.length > 0
        ? el(
            'dl',
            { class: 'stats' },
            ...model.summary.map((item) =>
              el(
                'div',
                { class: 'stat' },
                el('dt', {}, item.label),
                el('dd', {}, item.value),
                item.detail ? el('dd', { class: 'detail' }, item.detail) : null,
              ),
            ),
          )
        : null,
    );

    const warnings = model.warnings.map((warning) => el('div', { class: 'banner warning', role: 'status' }, warning));

    const footer = el(
      'footer',
      {},
      'Decoded with the ',
      el('a', { href: 'https://github.com/garmin/fit-javascript-sdk' }, 'Garmin FIT SDK'),
      ' · maps by ',
      el('a', { href: 'https://leafletjs.com' }, 'Leaflet'),
      ' · charts by ',
      el('a', { href: 'https://vega.github.io/vega-lite/' }, 'Vega-Lite'),
      ' · ',
      el('a', { href: 'https://github.com/thomascamminady/fit-viewer' }, 'fit-viewer on GitHub'),
    );

    this.root.replaceChildren(
      header,
      ...warnings,
      tablist,
      el('main', { class: 'views' }, this.panels.map, this.panels.chart, this.panels.data),
      footer,
    );

    const initial = [previous, persisted.view, 'map', 'chart', 'data'].find(
      (id): id is ViewId => id !== undefined && this.views[id as ViewId]?.available === true,
    );
    if (initial) {
      void this.show(initial);
    } else {
      post({ type: 'rendered', view: 'data' });
    }
  }

  private onTabKey(event: KeyboardEvent, current: ViewId): void {
    const enabled = VIEW_IDS.filter((id) => this.views[id]?.available);
    const index = enabled.indexOf(current);
    let next: ViewId | undefined;
    if (event.key === 'ArrowRight') {
      next = enabled[(index + 1) % enabled.length];
    } else if (event.key === 'ArrowLeft') {
      next = enabled[(index - 1 + enabled.length) % enabled.length];
    } else if (event.key === 'Home') {
      next = enabled[0];
    } else if (event.key === 'End') {
      next = enabled[enabled.length - 1];
    }
    if (next) {
      event.preventDefault();
      void this.show(next).then(() => this.tabs[next]?.focus());
    }
  }

  private async show(id: ViewId): Promise<void> {
    const view = this.views[id];
    if (!view?.available) {
      return;
    }
    if (this.active !== id) {
      this.active = id;
      for (const other of VIEW_IDS) {
        const selected = other === id;
        this.panels[other]!.hidden = !selected;
        this.tabs[other]!.setAttribute('aria-selected', String(selected));
        this.tabs[other]!.tabIndex = selected ? 0 : -1;
      }
      persist({ view: id });
    }
    try {
      await view.show();
      post({ type: 'rendered', view: id });
    } catch (error) {
      post({
        type: 'log',
        level: 'error',
        message: `Rendering the ${id} view failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
      });
      this.panels[id]!.replaceChildren(
        el('div', { class: 'banner error' }, `Could not render this view: ${String(error)}`),
      );
    }
  }

  private showError(fileName: string, message: string, detail?: string): void {
    this.reset();
    const reopen = el('button', { type: 'button' }, 'Reopen with another editor…');
    reopen.addEventListener('click', () => post({ type: 'reopenWith' }));
    this.root.replaceChildren(
      el(
        'div',
        { class: 'error-page', role: 'alert' },
        el('h1', {}, `Can't display ${fileName}`),
        el('p', {}, message),
        detail ? el('details', {}, el('summary', {}, 'Details'), el('pre', {}, detail)) : null,
        reopen,
      ),
    );
    post({ type: 'rendered', view: 'error' });
  }
}

const root = document.getElementById('app');
if (root) {
  const app = new App(root);
  window.addEventListener('message', (event: MessageEvent<HostMessage>) => app.handle(event.data));
  post({ type: 'ready' });
}
