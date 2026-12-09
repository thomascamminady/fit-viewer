/**
 * Types shared between the extension host and the webview.
 *
 * Everything in here must survive `webview.postMessage`, i.e. be plain JSON:
 * no `Date`, `BigInt`, `NaN`, typed arrays or class instances.
 */

/** A single table cell after normalisation (see `toCell`). */
export type Cell = string | number | boolean | null;

/** All messages of one type from the FIT file, in columnar-friendly form. */
export interface Table {
  /** Key used by the Garmin FIT SDK, e.g. `recordMesgs`. */
  name: string;
  columns: string[];
  /** Unit of each column ("" when unknown), aligned with `columns`. */
  units: string[];
  rows: Cell[][];
}

export interface SummaryItem {
  label: string;
  value: string;
  /** Optional secondary line, e.g. the maximum value. */
  detail?: string;
}

export interface SeriesField {
  name: string;
  units: string;
  values: (number | null)[];
  /** All non-null values are identical; plotting it is rarely useful. */
  constant: boolean;
  /** Whether the chart shows this field until the user changes the selection. */
  defaultVisible: boolean;
}

/** Numeric record data over time, ready to plot. */
export interface Series {
  /** Seconds since the first record, one entry per point. */
  elapsed: number[];
  fields: SeriesField[];
  /** Number of records before downsampling. */
  sourceLength: number;
}

/** `[latitude, longitude]` in degrees. */
export type LatLon = [number, number];

export interface LapMarker {
  /** 1-based lap number. */
  lap: number;
  position: LatLon;
}

export interface ActivityModel {
  title: string;
  subtitle: string;
  summary: SummaryItem[];
  /** Problems that did not stop decoding, shown as a banner. */
  warnings: string[];
  track: LatLon[];
  laps: LapMarker[];
  series: Series | null;
  tables: Table[];
}

export interface MapConfig {
  /** Leaflet tile URL template; empty disables the background map. */
  tileUrl: string;
  attribution: string;
}

export type ViewId = 'map' | 'chart' | 'data';

export const VIEW_IDS: readonly ViewId[] = ['map', 'chart', 'data'];

/** Messages sent from the extension host to the webview. */
export type HostMessage =
  | { type: 'load'; fileName: string; model: ActivityModel; map: MapConfig }
  | { type: 'error'; fileName: string; message: string; detail?: string }
  | { type: 'showView'; view: ViewId };

/** Messages sent from the webview to the extension host. */
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'rendered'; view: ViewId | 'error' }
  | { type: 'copyCsv'; table: string }
  | { type: 'saveCsv'; table: string }
  | { type: 'reopenWith' }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string };

const WEBVIEW_MESSAGE_TYPES = new Set<string>(['ready', 'rendered', 'copyCsv', 'saveCsv', 'reopenWith', 'log']);

/** Narrow an unknown `postMessage` payload to a {@link WebviewMessage}. */
export function isWebviewMessage(value: unknown): value is WebviewMessage {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const type = (value as { type?: unknown }).type;
  return typeof type === 'string' && WEBVIEW_MESSAGE_TYPES.has(type);
}
