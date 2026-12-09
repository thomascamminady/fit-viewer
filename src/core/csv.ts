import type { Cell, Table } from './protocol';

function escapeCsvCell(cell: Cell): string {
  if (cell === null) {
    return '';
  }
  const text = String(cell);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialise a table as CSV (RFC 4180 quoting, `\n` line endings, header row first). */
export function toCsv(table: Pick<Table, 'columns' | 'rows'>): string {
  const lines = [table.columns.map(escapeCsvCell).join(',')];
  for (const row of table.rows) {
    lines.push(table.columns.map((_, i) => escapeCsvCell(row[i] ?? null)).join(','));
  }
  return lines.join('\n') + '\n';
}
