import { describe, expect, it } from 'vitest';
import type { Cell } from '../../src/core/protocol';
import { cellText, compareCells, queryTable, type TableQuery } from '../../src/core/tableQuery';

const rows: Cell[][] = [
  ['b', 10, null],
  ['a', 2, 'x'],
  ['c', null, 'y'],
  ['A', 100, 'z'],
];

const base: TableQuery = { filter: '', sortColumn: null, sortDirection: 'asc', page: 0, pageSize: 10 };

describe('queryTable', () => {
  it('returns rows unchanged by default', () => {
    expect(queryTable(rows, base)).toEqual({ rows, matched: 4, page: 0, pageCount: 1, offset: 0 });
  });

  it('filters case-insensitively across all cells', () => {
    expect(queryTable(rows, { ...base, filter: 'A' }).rows.map((r) => r[0])).toEqual(['a', 'A']);
    expect(queryTable(rows, { ...base, filter: '10' }).rows.map((r) => r[0])).toEqual(['b', 'A']);
    expect(queryTable(rows, { ...base, filter: 'nothing' }).matched).toBe(0);
  });

  it('sorts numbers numerically and keeps empty cells last in both directions', () => {
    const asc = queryTable(rows, { ...base, sortColumn: 1 });
    expect(asc.rows.map((r) => r[1])).toEqual([2, 10, 100, null]);
    const desc = queryTable(rows, { ...base, sortColumn: 1, sortDirection: 'desc' });
    expect(desc.rows.map((r) => r[1])).toEqual([100, 10, 2, null]);
  });

  it('does not mutate the input', () => {
    const copy = rows.map((r) => r.slice());
    queryTable(rows, { ...base, sortColumn: 0 });
    expect(rows).toEqual(copy);
  });

  it('pages and clamps out-of-range pages', () => {
    const many: Cell[][] = Array.from({ length: 25 }, (_, i) => [i]);
    const second = queryTable(many, { ...base, page: 1 });
    expect(second).toMatchObject({ page: 1, pageCount: 3, offset: 10, matched: 25 });
    expect(second.rows[0]).toEqual([10]);
    expect(queryTable(many, { ...base, page: 99 })).toMatchObject({ page: 2, offset: 20 });
    expect(queryTable(many, { ...base, page: 99 }).rows).toHaveLength(5);
    expect(queryTable([], { ...base, page: 3 })).toMatchObject({ page: 0, pageCount: 1, matched: 0 });
  });
});

describe('cells', () => {
  it('renders floats without binary noise', () => {
    expect(cellText(0.1 + 0.2)).toBe('0.3');
    expect(cellText(172.3846435546875)).toBe('172.3846436');
    expect(cellText(573615003)).toBe('573615003');
    expect(cellText(null)).toBe('');
    expect(cellText(false)).toBe('false');
  });

  it('orders numbers before text before empty', () => {
    const sorted: Cell[] = ['b', null, 3, 'a10', 'a9', 1];
    expect(sorted.sort(compareCells)).toEqual([1, 3, 'a9', 'a10', 'b', null]);
  });
});
