import type { Cell } from './protocol';

export type SortDirection = 'asc' | 'desc';

export interface TableQuery {
  /** Case-insensitive substring that must appear in at least one cell. */
  filter: string;
  sortColumn: number | null;
  sortDirection: SortDirection;
  /** 0-based page index; clamped to the available pages. */
  page: number;
  pageSize: number;
}

export interface TableQueryResult {
  rows: Cell[][];
  /** Rows matching the filter, across all pages. */
  matched: number;
  page: number;
  pageCount: number;
  /** Index of the first row on this page within the matched rows. */
  offset: number;
}

/** Text used both for display and for filtering, so what you see is what you can search. */
export function cellText(cell: Cell): string {
  if (cell === null) {
    return '';
  }
  if (typeof cell === 'number') {
    return Number.isInteger(cell) ? String(cell) : String(Number(cell.toPrecision(10)));
  }
  return String(cell);
}

/** Total order for sorting: numbers < strings/booleans < empty, numbers numerically. */
export function compareCells(a: Cell, b: Cell): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  if (typeof a === 'number') {
    return -1;
  }
  if (typeof b === 'number') {
    return 1;
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

export function queryTable(rows: readonly Cell[][], query: TableQuery): TableQueryResult {
  const needle = query.filter.trim().toLowerCase();
  let matched: Cell[][] = needle
    ? rows.filter((row) => row.some((cell) => cellText(cell).toLowerCase().includes(needle)))
    : rows.slice();

  if (query.sortColumn !== null) {
    const column = query.sortColumn;
    const sign = query.sortDirection === 'asc' ? 1 : -1;
    // Keep empty cells last in both directions.
    matched = matched.sort((ra, rb) => {
      const a = ra[column] ?? null;
      const b = rb[column] ?? null;
      if (a === null || b === null) {
        return compareCells(a, b);
      }
      return sign * compareCells(a, b);
    });
  }

  const pageSize = Math.max(1, Math.floor(query.pageSize));
  const pageCount = Math.max(1, Math.ceil(matched.length / pageSize));
  const page = Math.min(Math.max(0, Math.floor(query.page)), pageCount - 1);
  const offset = page * pageSize;
  return {
    rows: matched.slice(offset, offset + pageSize),
    matched: matched.length,
    page,
    pageCount,
    offset,
  };
}
