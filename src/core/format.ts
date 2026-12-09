/** Human-readable formatting helpers. Pure and locale-independent so they are easy to test. */

/** `h:mm:ss` for an hour or more, otherwise `m:ss`. Negative or non-finite input gives `"–"`. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '–';
  }
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Metres below 1 km, kilometres with two decimals above. */
export function formatDistance(metres: number): string {
  if (!Number.isFinite(metres)) {
    return '–';
  }
  return metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(2)} km`;
}

export function formatSpeed(metresPerSecond: number): string {
  return `${(metresPerSecond * 3.6).toFixed(1)} km/h`;
}

/** Pace in `m:ss /km`; `"–"` when standing still. */
export function formatPace(metresPerSecond: number): string {
  if (!(metresPerSecond > 0)) {
    return '–';
  }
  return `${formatDuration(1000 / metresPerSecond)} /km`;
}

/** A FIT value as plain text: strings and numbers as-is, anything else as JSON. */
export function asText(value: unknown): string {
  switch (typeof value) {
    case 'undefined':
      return '';
    case 'string':
      return value;
    case 'number':
    case 'boolean':
    case 'bigint':
      return String(value);
    default:
      return value === null ? '' : (JSON.stringify(value) ?? '');
  }
}

/** Turn a FIT enum string such as `indoorCycling` into `Indoor cycling`. */
export function humanize(value: unknown): string {
  const text = asText(value)
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()
    .trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** `2024-11-02 09:08` for a UTC date shifted by `utcOffsetSeconds`, with the offset appended when known. */
export function formatLocalDateTime(date: Date, utcOffsetSeconds: number | null): string {
  const shifted = new Date(date.getTime() + (utcOffsetSeconds ?? 0) * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const text =
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ` +
    `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
  if (utcOffsetSeconds === null) {
    return `${text} UTC`;
  }
  const sign = utcOffsetSeconds < 0 ? '-' : '+';
  const abs = Math.abs(Math.round(utcOffsetSeconds / 60));
  return `${text} (UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)})`;
}

/** Thousands separators with a fixed (locale-independent) format, e.g. `12,345`. */
export function formatCount(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
