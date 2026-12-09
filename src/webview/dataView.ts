import { formatCount } from '../core/format';
import type { Table, WebviewMessage } from '../core/protocol';
import { cellText, queryTable, type SortDirection } from '../core/tableQuery';
import { debounce, el } from './dom';
import type { View } from './view';

const PAGE_SIZE = 100;

export class DataView implements View {
  private built = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly tables: readonly Table[],
    private readonly post: (message: WebviewMessage) => void,
  ) {}

  get available(): boolean {
    return this.tables.length > 0;
  }

  readonly unavailableReason = 'This file has no messages.';

  show(): Promise<void> {
    if (!this.built) {
      this.built = true;
      const sections = this.tables.map((table, i) => new TableSection(table, this.post, i === 0).element);
      this.container.replaceChildren(el('div', { class: 'tables' }, ...sections));
    }
    return Promise.resolve();
  }

  dispose(): void {
    this.container.replaceChildren();
  }
}

class TableSection {
  readonly element: HTMLDetailsElement;
  private body: HTMLElement | undefined;
  private filter = '';
  private sortColumn: number | null = null;
  private sortDirection: SortDirection = 'asc';
  private page = 0;

  constructor(
    private readonly table: Table,
    private readonly post: (message: WebviewMessage) => void,
    open: boolean,
  ) {
    const actions = el(
      'span',
      { class: 'actions' },
      this.actionButton('Copy CSV', 'Copy all rows to the clipboard as CSV', { type: 'copyCsv', table: table.name }),
      this.actionButton('Export CSV…', 'Save all rows to a CSV file', { type: 'saveCsv', table: table.name }),
    );
    const summary = el(
      'summary',
      {},
      el('span', { class: 'table-name' }, table.name),
      el(
        'span',
        { class: 'table-meta' },
        `${formatCount(table.rows.length)} ${table.rows.length === 1 ? 'row' : 'rows'} · ${table.columns.length} columns`,
      ),
      actions,
    );
    this.element = el('details', { class: 'table-section' }, summary);
    this.element.addEventListener('toggle', () => {
      if (this.element.open && !this.body) {
        this.build();
      }
    });
    this.element.open = open;
    if (open) {
      this.build();
    }
  }

  private actionButton(label: string, title: string, message: WebviewMessage): HTMLButtonElement {
    const button = el('button', { class: 'secondary', type: 'button', title }, label);
    button.addEventListener('click', (event) => {
      // Buttons live inside <summary>; don't toggle the section.
      event.preventDefault();
      event.stopPropagation();
      this.post(message);
    });
    return button;
  }

  private build(): void {
    const search = el('input', {
      type: 'search',
      placeholder: 'Filter rows…',
      'aria-label': `Filter ${this.table.name}`,
      spellcheck: 'false',
    });
    search.addEventListener(
      'input',
      debounce(() => {
        this.filter = search.value;
        this.page = 0;
        this.renderBody();
      }, 150),
    );
    this.body = el('div', { class: 'table-body' });
    this.element.append(el('div', { class: 'table-tools' }, search), this.body);
    this.renderBody();
  }

  private renderBody(): void {
    const body = this.body!;
    const { columns, units } = this.table;
    const result = queryTable(this.table.rows, {
      filter: this.filter,
      sortColumn: this.sortColumn,
      sortDirection: this.sortDirection,
      page: this.page,
      pageSize: PAGE_SIZE,
    });
    this.page = result.page;

    const headerCells = columns.map((column, i) => {
      const sorted = this.sortColumn === i;
      const th = el(
        'th',
        {
          scope: 'col',
          tabindex: 0,
          'aria-sort': sorted ? (this.sortDirection === 'asc' ? 'ascending' : 'descending') : 'none',
          title: `Sort by ${column}`,
        },
        el('span', { class: 'column-name' }, column),
        units[i] ? el('span', { class: 'unit' }, units[i]) : null,
      );
      const toggleSort = (refocus: boolean) => {
        if (!sorted) {
          this.sortColumn = i;
          this.sortDirection = 'asc';
        } else if (this.sortDirection === 'asc') {
          this.sortDirection = 'desc';
        } else {
          this.sortColumn = null;
        }
        this.page = 0;
        this.renderBody();
        if (refocus) {
          body.querySelectorAll('th')[i]?.focus();
        }
      };
      th.addEventListener('click', () => toggleSort(false));
      th.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleSort(true);
        }
      });
      return th;
    });

    const rows = result.rows.map((row) =>
      el(
        'tr',
        {},
        ...columns.map((_, i) => {
          const cell = row[i] ?? null;
          return el('td', typeof cell === 'number' ? { class: 'num' } : {}, cellText(cell));
        }),
      ),
    );

    const tableElement = el('table', {}, el('thead', {}, el('tr', {}, ...headerCells)), el('tbody', {}, ...rows));

    const pager = el('div', { class: 'pager' });
    if (result.matched === 0) {
      pager.append('No matching rows.');
    } else {
      const first = result.offset + 1;
      const last = result.offset + result.rows.length;
      const prev = el('button', { class: 'secondary', type: 'button', disabled: result.page === 0 }, '‹ Previous');
      const next = el(
        'button',
        { class: 'secondary', type: 'button', disabled: result.page >= result.pageCount - 1 },
        'Next ›',
      );
      prev.addEventListener('click', () => {
        this.page--;
        this.renderBody();
      });
      next.addEventListener('click', () => {
        this.page++;
        this.renderBody();
      });
      const of =
        result.matched === this.table.rows.length
          ? formatCount(result.matched)
          : `${formatCount(result.matched)} matching`;
      pager.append(prev, el('span', {}, `${formatCount(first)}–${formatCount(last)} of ${of}`), next);
    }

    body.replaceChildren(el('div', { class: 'table-scroll' }, tableElement), pager);
  }
}
