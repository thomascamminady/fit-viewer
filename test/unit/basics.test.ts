import { describe, expect, it } from 'vitest';
import { finiteOrNull, toCell } from '../../src/core/cells';
import { toCsv } from '../../src/core/csv';
import { bucketMean, bucketRanges, decimate } from '../../src/core/downsample';
import {
  formatCount,
  formatDistance,
  formatDuration,
  formatLocalDateTime,
  formatPace,
  formatSpeed,
  humanize,
} from '../../src/core/format';
import { isWebviewMessage } from '../../src/core/protocol';

describe('toCell', () => {
  it.each<[string, unknown, unknown]>([
    ['undefined', undefined, null],
    ['null', null, null],
    ['integer', 42, 42],
    ['float', 1.5, 1.5],
    ['NaN (invalid FIT value)', Number.NaN, null],
    ['Infinity', Number.POSITIVE_INFINITY, null],
    ['string', 'running', 'running'],
    ['boolean', true, true],
    ['Date', new Date('2024-01-02T03:04:05Z'), '2024-01-02T03:04:05.000Z'],
    ['invalid Date', new Date(Number.NaN), null],
    ['safe bigint', 123n, 123],
    ['huge bigint', 2n ** 63n, '9223372036854775808'],
    ['array', [1, 2, 3], '[1,2,3]'],
    ['array with NaN and bigint', [1, Number.NaN, 5n], '[1,null,5]'],
    ['typed array', new Uint8Array([1, 2]), '[1,2]'],
    ['object', { 0: 'a', 1: 2 }, '{"0":"a","1":2}'],
    ['nested date', { at: new Date('2024-01-01T00:00:00Z') }, '{"at":"2024-01-01T00:00:00.000Z"}'],
  ])('%s', (_name, input, expected) => {
    expect(toCell(input)).toEqual(expected);
  });
});

describe('finiteOrNull', () => {
  it('accepts finite numbers and bigints only', () => {
    expect(finiteOrNull(3)).toBe(3);
    expect(finiteOrNull(7n)).toBe(7);
    expect(finiteOrNull(Number.NaN)).toBeNull();
    expect(finiteOrNull('3')).toBeNull();
    expect(finiteOrNull(undefined)).toBeNull();
  });
});

describe('toCsv', () => {
  it('writes a header and quotes only where needed', () => {
    const csv = toCsv({
      columns: ['a', 'b,c', 'd'],
      rows: [
        [1, 'plain', null],
        [2.5, 'has "quotes"', 'multi\nline'],
      ],
    });
    expect(csv).toBe('a,"b,c",d\n1,plain,\n2.5,"has ""quotes""","multi\nline"\n');
  });

  it('pads short rows', () => {
    expect(toCsv({ columns: ['a', 'b'], rows: [[1]] })).toBe('a,b\n1,\n');
  });
});

describe('formatting', () => {
  it.each([
    [0, '0:00'],
    [59.6, '1:00'],
    [61, '1:01'],
    [3599, '59:59'],
    [3600, '1:00:00'],
    [36_000 + 62, '10:01:02'],
    [-1, '–'],
    [Number.NaN, '–'],
  ])('formatDuration(%d) = %s', (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
  });

  it('formats distances', () => {
    expect(formatDistance(999.4)).toBe('999 m');
    expect(formatDistance(1000)).toBe('1.00 km');
    expect(formatDistance(42_195)).toBe('42.20 km');
  });

  it('formats speed and pace', () => {
    expect(formatSpeed(10)).toBe('36.0 km/h');
    expect(formatPace(1000 / 300)).toBe('5:00 /km');
    expect(formatPace(0)).toBe('–');
  });

  it('humanizes FIT enum strings', () => {
    expect(humanize('indoorCycling')).toBe('Indoor cycling');
    expect(humanize('running')).toBe('Running');
    expect(humanize('fenix7Pro')).toBe('Fenix 7 pro');
    expect(humanize(undefined)).toBe('');
    expect(humanize(42)).toBe('42');
  });

  it('formats local date-times with their UTC offset', () => {
    const date = new Date('2024-11-02T23:30:00Z');
    expect(formatLocalDateTime(date, null)).toBe('2024-11-02 23:30 UTC');
    expect(formatLocalDateTime(date, 3600)).toBe('2024-11-03 00:30 (UTC+01:00)');
    expect(formatLocalDateTime(date, -9.5 * 3600)).toBe('2024-11-02 14:00 (UTC-09:30)');
  });

  it('groups thousands', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(1234567)).toBe('1,234,567');
  });
});

describe('downsampling', () => {
  it('splits a range into contiguous buckets that cover every sample', () => {
    for (const [length, max] of [
      [10, 3],
      [1000, 7],
      [5, 10],
      [1, 1],
    ] as const) {
      const ranges = bucketRanges(length, max);
      expect(ranges.length).toBe(Math.min(length, max));
      expect(ranges[0]![0]).toBe(0);
      expect(ranges.at(-1)![1]).toBe(length);
      ranges.slice(1).forEach(([start], i) => expect(start).toBe(ranges[i]![1]));
    }
  });

  it('averages buckets, ignoring gaps', () => {
    expect(bucketMean([1, null, 3, 10], 0, 3)).toBe(2);
    expect(bucketMean([null, null], 0, 2)).toBeNull();
  });

  it('decimates while keeping both ends', () => {
    const items = Array.from({ length: 101 }, (_, i) => i);
    expect(decimate(items, 5)).toEqual([0, 25, 50, 75, 100]);
    expect(decimate([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });
});

describe('isWebviewMessage', () => {
  it('accepts known message types only', () => {
    expect(isWebviewMessage({ type: 'ready' })).toBe(true);
    expect(isWebviewMessage({ type: 'copyCsv', table: 'recordMesgs' })).toBe(true);
    expect(isWebviewMessage({ type: 'deleteEverything' })).toBe(false);
    expect(isWebviewMessage('ready')).toBe(false);
    expect(isWebviewMessage(null)).toBe(false);
  });
});
