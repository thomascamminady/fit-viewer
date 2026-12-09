import type { Cell } from './protocol';

/**
 * Convert any value produced by the FIT SDK into a JSON-safe table cell.
 *
 * - `Date` becomes an ISO-8601 string (UTC).
 * - `NaN`/`±Infinity` (the SDK's "invalid" marker after scaling) become `null`.
 * - `BigInt` (64-bit fields) becomes a number when it is exactly representable, else a string.
 * - Arrays and objects (array fields, developer fields) become compact JSON.
 */
export function toCell(value: unknown): Cell {
  switch (typeof value) {
    case 'undefined':
      return null;
    case 'number':
      return Number.isFinite(value) ? value : null;
    case 'string':
    case 'boolean':
      return value;
    case 'bigint':
      return bigintToCell(value);
    case 'object':
      if (value === null) {
        return null;
      }
      if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
      }
      return JSON.stringify(value, jsonReplacer);
    default:
      return String(value);
  }
}

function bigintToCell(value: bigint): number | string {
  const asNumber = Number(value);
  return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
}

function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    return bigintToCell(value);
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return null;
  }
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return Array.from(value as unknown as ArrayLike<number>);
  }
  return value;
}

/** A finite number, or `null` for anything else (including `NaN`). */
export function finiteOrNull(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    const asNumber = Number(value);
    return Number.isFinite(asNumber) ? asNumber : null;
  }
  return null;
}
