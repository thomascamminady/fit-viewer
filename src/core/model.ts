import { finiteOrNull, toCell } from './cells';
import { bucketMean, bucketRanges, decimate } from './downsample';
import {
  asText,
  formatCount,
  formatDistance,
  formatDuration,
  formatLocalDateTime,
  formatPace,
  formatSpeed,
  humanize,
} from './format';
import type { ActivityModel, Cell, LapMarker, LatLon, Series, SeriesField, SummaryItem, Table } from './protocol';

type Message = Record<string, unknown>;
type Messages = Record<string, Message[]>;

export interface ModelOptions {
  /** Problems reported by the decoder. */
  warnings?: string[];
  /** Unit lookup, e.g. from the FIT profile. */
  unitsFor?: (messageKey: string, field: string) => string;
  /** Upper bound for points per chart series. */
  maxChartPoints?: number;
  /** Upper bound for points of the map track. */
  maxTrackPoints?: number;
}

const DEFAULT_MAX_CHART_POINTS = 3000;
const DEFAULT_MAX_TRACK_POINTS = 20000;

/** Seconds between the Unix epoch and the FIT epoch (1989-12-31T00:00:00Z). */
const FIT_EPOCH_OFFSET_SECONDS = 631065600;

/** Build everything the webview needs from decoded FIT messages. */
export function buildActivityModel(messages: Messages, options: ModelOptions = {}): ActivityModel {
  const unitsFor = options.unitsFor ?? (() => '');
  const records = messages.recordMesgs ?? [];
  const track = buildTrack(records, options.maxTrackPoints ?? DEFAULT_MAX_TRACK_POINTS);
  const { title, subtitle, summary } = buildSummary(messages);

  return {
    title,
    subtitle,
    summary,
    warnings: options.warnings ?? [],
    track,
    laps: track.length > 0 ? buildLapMarkers(messages.lapMesgs ?? [], records) : [],
    series: buildSeries(
      records,
      (field) => unitsFor('recordMesgs', field),
      options.maxChartPoints ?? DEFAULT_MAX_CHART_POINTS,
    ),
    tables: buildTables(messages, unitsFor),
  };
}

// ---------------------------------------------------------------------------------------------
// Positions

/** Convert FIT semicircles (2^31 = 180°) to degrees. */
export function semicirclesToDegrees(semicircles: number): number {
  return semicircles * (180 / 2 ** 31);
}

/** A valid `[lat, lon]` from two semicircle values, or `null`. Rejects the (0, 0) placeholder some devices write. */
export function toLatLon(lat: unknown, lon: unknown): LatLon | null {
  const la = finiteOrNull(lat);
  const lo = finiteOrNull(lon);
  if (la === null || lo === null || (la === 0 && lo === 0)) {
    return null;
  }
  const position: LatLon = [semicirclesToDegrees(la), semicirclesToDegrees(lo)];
  return Math.abs(position[0]) <= 90 && Math.abs(position[1]) <= 180 ? position : null;
}

export function buildTrack(records: readonly Message[], maxPoints: number): LatLon[] {
  const track: LatLon[] = [];
  for (const record of records) {
    const position = toLatLon(record.positionLat, record.positionLong);
    if (position) {
      track.push(position);
    }
  }
  return decimate(track, maxPoints);
}

/**
 * Where each lap starts. Uses the lap's own start position and falls back to the first record
 * with a position at or after the lap's start time, since not every device writes lap positions.
 */
export function buildLapMarkers(laps: readonly Message[], records: readonly Message[]): LapMarker[] {
  if (laps.length < 2) {
    return [];
  }
  const timed = records
    .map((r) => ({ time: timeOf(r.timestamp), position: toLatLon(r.positionLat, r.positionLong) }))
    .filter((r): r is { time: number; position: LatLon } => r.time !== null && r.position !== null)
    .sort((a, b) => a.time - b.time);

  const markers: LapMarker[] = [];
  laps.forEach((lap, index) => {
    let position = toLatLon(lap.startPositionLat, lap.startPositionLong);
    const start = timeOf(lap.startTime);
    if (!position && start !== null) {
      position = timed[lowerBound(timed, start)]?.position ?? null;
    }
    if (position) {
      markers.push({ lap: index + 1, position });
    }
  });
  return markers;
}

function lowerBound(items: readonly { time: number }[], time: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid]!.time < time) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function timeOf(value: unknown): number | null {
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Chart series

const NOT_PLOTTED = new Set(['timestamp', 'positionLat', 'positionLong']);

/** Fields that are usually redundant or monotonic, hidden until the user enables them. */
const HIDDEN_BY_DEFAULT = new Set([
  'distance',
  'fractionalCadence',
  'accumulatedPower',
  'calories',
  'cycles',
  'totalCycles',
  'timeFromCourse',
  'compressedSpeedDistance',
]);

/** When both exist, the `enhanced*` variant is preferred (it has more range/precision). */
const ENHANCED_VARIANTS: Record<string, string> = {
  speed: 'enhancedSpeed',
  altitude: 'enhancedAltitude',
  respirationRate: 'enhancedRespirationRate',
};

const PREFERRED_ORDER = [
  'heartRate',
  'enhancedSpeed',
  'speed',
  'power',
  'cadence',
  'enhancedAltitude',
  'altitude',
  'grade',
  'verticalSpeed',
  'temperature',
  'enhancedRespirationRate',
  'respirationRate',
];

export function buildSeries(
  records: readonly Message[],
  unitsFor: (field: string) => string,
  maxPoints: number,
): Series | null {
  const timed = records
    .map((record) => ({ record, time: timeOf(record.timestamp) }))
    .filter((r): r is { record: Message; time: number } => r.time !== null)
    .sort((a, b) => a.time - b.time);
  if (timed.length < 2) {
    return null;
  }

  const candidates = new Set<string>();
  for (const { record } of timed) {
    for (const key of Object.keys(record)) {
      if (!NOT_PLOTTED.has(key)) {
        candidates.add(key);
      }
    }
  }

  const fullFields = new Map<string, (number | null)[]>();
  for (const name of candidates) {
    let numeric = 0;
    let plottable = true;
    const values = timed.map(({ record }) => {
      const raw = record[name];
      if (raw === undefined || raw === null || (typeof raw === 'number' && Number.isNaN(raw))) {
        return null;
      }
      const value = finiteOrNull(raw);
      if (value === null) {
        plottable = false;
      } else {
        numeric++;
      }
      return value;
    });
    if (plottable && numeric >= 2) {
      fullFields.set(name, values);
    }
  }
  if (fullFields.size === 0) {
    return null;
  }

  const t0 = timed[0]!.time;
  const fullElapsed = timed.map(({ time }) => (time - t0) / 1000);
  const ranges = bucketRanges(fullElapsed.length, maxPoints);
  const reduce = (values: readonly (number | null)[]) =>
    ranges.length === values.length ? values.slice() : ranges.map(([s, e]) => bucketMean(values, s, e));

  const order = (name: string) => {
    const i = PREFERRED_ORDER.indexOf(name);
    return i === -1 ? PREFERRED_ORDER.length : i;
  };
  const names = [...fullFields.keys()].sort((a, b) => order(a) - order(b));

  const fields: SeriesField[] = names.map((name) => {
    const values = fullFields.get(name)!;
    const present = values.filter((v): v is number => v !== null);
    const constant = present.every((v) => v === present[0]);
    const enhanced = ENHANCED_VARIANTS[name];
    const supersededByEnhanced = enhanced !== undefined && fullFields.has(enhanced);
    return {
      name,
      units: unitsFor(name),
      values: reduce(values),
      constant,
      defaultVisible: !constant && !supersededByEnhanced && !HIDDEN_BY_DEFAULT.has(name),
    };
  });

  return {
    elapsed: reduce(fullElapsed).map((v) => v ?? 0),
    fields,
    sourceLength: timed.length,
  };
}

// ---------------------------------------------------------------------------------------------
// Tables

const TABLE_ORDER = ['recordMesgs', 'sessionMesgs', 'lapMesgs'];

export function buildTables(messages: Messages, unitsFor: (messageKey: string, field: string) => string): Table[] {
  const names = Object.keys(messages).filter((name) => messages[name]!.length > 0);
  const rank = (name: string) => {
    const i = TABLE_ORDER.indexOf(name);
    return i === -1 ? TABLE_ORDER.length : i;
  };
  // Array.prototype.sort is stable, so the file's own order is kept for the rest.
  names.sort((a, b) => rank(a) - rank(b));

  return names.map((name) => {
    const rows = messages[name]!;
    const columnSet = new Set<string>();
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        columnSet.add(key);
      }
    }
    const columns = [...columnSet];
    const ts = columns.indexOf('timestamp');
    if (ts > 0) {
      columns.splice(ts, 1);
      columns.unshift('timestamp');
    }
    // Date-times are shown as ISO strings, so the profile's unit ("s" since the FIT epoch) would mislead.
    const isDate = (column: string) => rows.some((row) => row[column] instanceof Date);
    return {
      name,
      columns,
      units: columns.map((column) => (isDate(column) ? '' : unitsFor(name, column))),
      rows: rows.map((row): Cell[] => columns.map((column) => toCell(row[column]))),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Summary

const PACE_SPORTS = new Set(['running', 'walking', 'hiking']);
const STEP_CADENCE_SPORTS = PACE_SPORTS;

function num(message: Message | undefined, ...keys: string[]): number | null {
  if (!message) {
    return null;
  }
  for (const key of keys) {
    const value = finiteOrNull(message[key]);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

/** Offset of the activity's local time from UTC, in seconds, if the file records it. */
export function utcOffsetSeconds(messages: Messages): number | null {
  const activity = messages.activityMesgs?.[0];
  const local = finiteOrNull(activity?.localTimestamp);
  const utc = timeOf(activity?.timestamp);
  if (local === null || utc === null) {
    return null;
  }
  const offset = local + FIT_EPOCH_OFFSET_SECONDS - utc / 1000;
  // Real offsets are whole quarter hours within ±14 h; anything else is a bogus clock.
  return Math.abs(offset) <= 14 * 3600 ? Math.round(offset / 900) * 900 : null;
}

function sessionSummary(session: Message): SummaryItem[] {
  const sport = asText(session.sport);
  const items: SummaryItem[] = [];
  const add = (label: string, value: string | null, detail?: string | null) => {
    if (value !== null) {
      items.push(detail ? { label, value, detail } : { label, value });
    }
  };

  const timer = num(session, 'totalTimerTime');
  const elapsed = num(session, 'totalElapsedTime');
  add(
    'Duration',
    timer !== null ? formatDuration(timer) : elapsed !== null ? formatDuration(elapsed) : null,
    timer !== null && elapsed !== null && elapsed - timer >= 1 ? `elapsed ${formatDuration(elapsed)}` : null,
  );

  const distance = num(session, 'totalDistance');
  add('Distance', distance !== null && distance > 0 ? formatDistance(distance) : null);

  const avgSpeed = num(session, 'enhancedAvgSpeed', 'avgSpeed');
  const maxSpeed = num(session, 'enhancedMaxSpeed', 'maxSpeed');
  if (avgSpeed !== null && avgSpeed > 0) {
    if (PACE_SPORTS.has(sport)) {
      add('Pace', formatPace(avgSpeed), maxSpeed ? `best ${formatPace(maxSpeed)}` : null);
    } else {
      add('Speed', formatSpeed(avgSpeed), maxSpeed ? `max ${formatSpeed(maxSpeed)}` : null);
    }
  }

  const avgHr = num(session, 'avgHeartRate');
  const maxHr = num(session, 'maxHeartRate');
  add(
    'Heart rate',
    avgHr !== null ? `${Math.round(avgHr)} bpm` : null,
    maxHr !== null ? `max ${Math.round(maxHr)}` : null,
  );

  const avgPower = num(session, 'avgPower');
  const np = num(session, 'normalizedPower');
  add('Power', avgPower !== null ? `${Math.round(avgPower)} W` : null, np !== null ? `NP ${Math.round(np)} W` : null);

  const cadence = num(session, 'avgRunningCadence', 'avgCadence');
  if (cadence !== null && cadence > 0) {
    if (STEP_CADENCE_SPORTS.has(sport)) {
      const fractional = num(session, 'avgFractionalCadence') ?? 0;
      add('Cadence', `${Math.round((cadence + fractional) * 2)} spm`);
    } else {
      add('Cadence', `${Math.round(cadence)} rpm`);
    }
  }

  const ascent = num(session, 'totalAscent');
  const descent = num(session, 'totalDescent');
  add(
    'Elevation',
    ascent !== null ? `${Math.round(ascent)} m ↑` : null,
    descent !== null ? `${Math.round(descent)} m ↓` : null,
  );

  const calories = num(session, 'totalCalories');
  add('Energy', calories !== null && calories > 0 ? `${Math.round(calories)} kcal` : null);

  const avgTemp = num(session, 'avgTemperature');
  const minTemp = num(session, 'minTemperature');
  const maxTemp = num(session, 'maxTemperature');
  add(
    'Temperature',
    avgTemp !== null ? `${Math.round(avgTemp)} °C` : null,
    minTemp !== null && maxTemp !== null ? `${Math.round(minTemp)}–${Math.round(maxTemp)} °C` : null,
  );

  return items;
}

function multiSessionSummary(sessions: readonly Message[]): SummaryItem[] {
  const sum = (key: string) =>
    sessions.reduce<number | null>((acc, s) => {
      const v = num(s, key);
      return v === null ? acc : (acc ?? 0) + v;
    }, null);
  const items: SummaryItem[] = [
    { label: 'Sessions', value: String(sessions.length), detail: sessions.map((s) => humanize(s.sport)).join(' · ') },
  ];
  const timer = sum('totalTimerTime');
  if (timer !== null) {
    items.push({ label: 'Duration', value: formatDuration(timer) });
  }
  const distance = sum('totalDistance');
  if (distance !== null && distance > 0) {
    items.push({ label: 'Distance', value: formatDistance(distance) });
  }
  const ascent = sum('totalAscent');
  if (ascent !== null) {
    items.push({ label: 'Elevation', value: `${Math.round(ascent)} m ↑` });
  }
  const calories = sum('totalCalories');
  if (calories !== null && calories > 0) {
    items.push({ label: 'Energy', value: `${Math.round(calories)} kcal` });
  }
  return items;
}

function recordSummary(records: readonly Message[]): SummaryItem[] {
  const times = records.map((r) => timeOf(r.timestamp)).filter((t): t is number => t !== null);
  const items: SummaryItem[] = [{ label: 'Records', value: formatCount(records.length) }];
  if (times.length >= 2) {
    items.push({ label: 'Duration', value: formatDuration((Math.max(...times) - Math.min(...times)) / 1000) });
  }
  const distances = records.map((r) => num(r, 'distance')).filter((d): d is number => d !== null);
  if (distances.length > 0 && Math.max(...distances) > 0) {
    items.push({ label: 'Distance', value: formatDistance(Math.max(...distances)) });
  }
  return items;
}

function deviceName(fileId: Message | undefined): string {
  if (!fileId) {
    return '';
  }
  const product = fileId.garminProduct ?? fileId.productName ?? fileId.product;
  return [asText(fileId.manufacturer), asText(product)].filter(Boolean).join(' ');
}

export function buildSummary(messages: Messages): { title: string; subtitle: string; summary: SummaryItem[] } {
  const fileId = messages.fileIdMesgs?.[0];
  const sessions = messages.sessionMesgs ?? [];
  const records = messages.recordMesgs ?? [];
  const offset = utcOffsetSeconds(messages);

  let title: string;
  let summary: SummaryItem[];
  let start: number | null;

  if (sessions.length === 1) {
    const session = sessions[0]!;
    const subSport = session.subSport !== undefined && session.subSport !== 'generic' ? humanize(session.subSport) : '';
    title = [humanize(session.sport) || 'Activity', subSport].filter(Boolean).join(' · ');
    summary = sessionSummary(session);
    start = timeOf(session.startTime);
  } else if (sessions.length > 1) {
    title = 'Multisport';
    summary = multiSessionSummary(sessions);
    start = timeOf(sessions[0]!.startTime);
  } else if (records.length > 0) {
    title = humanize(fileId?.type) || 'Activity';
    summary = recordSummary(records);
    start = timeOf(records[0]!.timestamp);
  } else {
    title = fileId?.type !== undefined ? `${humanize(fileId.type)} file` : 'FIT file';
    const total = Object.values(messages).reduce((acc, list) => acc + list.length, 0);
    summary = [{ label: 'Messages', value: formatCount(total), detail: `${Object.keys(messages).length} types` }];
    start = null;
  }

  start ??= timeOf(fileId?.timeCreated);
  const subtitle = [start !== null ? formatLocalDateTime(new Date(start), offset) : '', deviceName(fileId)]
    .filter(Boolean)
    .join(' · ');

  return { title, subtitle, summary };
}
