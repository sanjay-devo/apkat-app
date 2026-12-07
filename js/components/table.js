import { h, clear, cx } from './dom.js';
import { icon } from './icons.js';
import { skeletonTable, emptyState, errorState } from './feedback.js';

/**
 * Reusable data table with search, filters, sorting and pagination.
 *
 * columns: [{ key, label, render(row) -> Node|string, sortValue(row), searchValue(row),
 *             sortable (default true), align, className }]
 * filters: [{ key, label, options: array | (rows) => array, test(row, value), allLabel, initial }]
 *
 * The toolbar is built once (so the search box keeps focus); only the body and
 * pager re-render when data, search, filters, sort or page change.
 */
export function createTable({
  columns,
  rowKey = (r) => r.id,
  pageSize = 10,
  pageSizes = [10, 25, 50, 100],
  searchable = true,
  searchPlaceholder = 'Search',
  filters = [],
  initialSort = null,
  initialQuery = '',
  onRowClick = null,
  empty = { title: 'Nothing here yet' },
  emptyFiltered = { icon: 'search', title: 'No matches', message: 'Try a different search term or clear the filters.' },
  toolbarEnd = [],
  caption = '',
}) {
  const state = {
    rows: [],
    query: initialQuery,
    filters: Object.fromEntries(filters.map((f) => [f.key, f.initial ?? ''])),
    sort: initialSort ? { ...initialSort } : null,
    page: 1,
    pageSize,
    loading: true,
    error: null,
    retry: null,
  };

  const searchInput = searchable ? h('input', {
    class: 'input input-search', type: 'search', placeholder: searchPlaceholder, 'aria-label': searchPlaceholder, value: initialQuery,
    onInput: (e) => { state.query = e.target.value; state.page = 1; renderBody(); },
  }) : null;

  const filterSelects = filters.map((f) => {
    const sel = h('select', {
      class: 'select select-sm', 'aria-label': f.label,
      onChange: (e) => { state.filters[f.key] = e.target.value; state.page = 1; renderBody(); },
    });
    return { f, sel };
  });

  const toolbar = h('div', { class: 'table-toolbar' },
    h('div', { class: 'table-toolbar-start' },
      searchInput ? h('div', { class: 'search-wrap' }, icon('search', { size: 16 }), searchInput) : null,
      filterSelects.map((x) => x.sel)),
    toolbarEnd.length ? h('div', { class: 'table-toolbar-end' }, toolbarEnd) : null);

  const thead = h('thead');
  const tbody = h('tbody');
  const scroller = h('div', { class: 'table-scroll' },
    h('table', { class: 'table' }, caption ? h('caption', { class: 'sr-only' }, caption) : null, thead, tbody));
  const stateHost = h('div', { class: 'table-state' });
  const pager = h('div', { class: 'table-pager' });
  const root = h('div', { class: 'card table-card' }, toolbar, scroller, stateHost, pager);

  function renderHead() {
    clear(thead);
    const tr = h('tr');
    for (const c of columns) {
      const sortable = c.sortable !== false;
      const sorted = sortable && state.sort?.key === c.key;
      const ariaSort = !sortable ? null : sorted ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
      tr.appendChild(h('th', { scope: 'col', class: cx(c.align && `align-${c.align}`), 'aria-sort': ariaSort },
        sortable
          ? h('button', { type: 'button', class: 'th-sort', onClick: () => toggleSort(c.key) },
            c.label, h('span', { class: 'sort-ind', 'aria-hidden': 'true' }, sorted ? (state.sort.dir === 'asc' ? '↑' : '↓') : ''))
          : (c.label ? c.label : h('span', { class: 'sr-only' }, 'Actions'))));
    }
    thead.appendChild(tr);
  }

  function toggleSort(key) {
    if (state.sort?.key === key) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
    else state.sort = { key, dir: 'asc' };
    renderHead();
    renderBody();
  }

  function optionList(f) {
    const raw = typeof f.options === 'function' ? f.options(state.rows) : f.options;
    return raw.map((o) => (typeof o === 'object' ? o : { value: String(o), label: String(o) }));
  }

  function refreshFilterOptions() {
    for (const { f, sel } of filterSelects) {
      const opts = optionList(f);
      const current = state.filters[f.key];
      clear(sel);
      sel.appendChild(h('option', { value: '' }, f.allLabel || `All: ${f.label}`));
      for (const o of opts) sel.appendChild(h('option', { value: o.value }, o.label));
      const keep = opts.some((o) => String(o.value) === String(current));
      sel.value = keep ? current : '';
      state.filters[f.key] = sel.value;
    }
  }

  function getFiltered() {
    const q = state.query.trim().toLowerCase();
    let rows = state.rows.filter((r) => {
      for (const f of filters) {
        const v = state.filters[f.key];
        if (v !== '' && v != null && !f.test(r, v)) return false;
      }
      if (!q) return true;
      return columns.some((c) => {
        const sv = c.searchValue ? c.searchValue(r) : c.sortValue ? c.sortValue(r) : r[c.key];
        return sv != null && String(sv).toLowerCase().includes(q);
      });
    });
    if (state.sort) {
      const col = columns.find((c) => c.key === state.sort.key);
      if (col) {
        const get = col.sortValue || ((r) => r[col.key]);
        const dir = state.sort.dir === 'asc' ? 1 : -1;
        rows = rows.map((r, i) => [r, i, get(r)]).sort((a, b) => {
          const x = a[2];
          const y = b[2];
          const xn = x == null || x === '';
          const yn = y == null || y === '';
          if (xn || yn) return xn && yn ? a[1] - b[1] : xn ? 1 : -1; // empty values always last
          return compare(x, y) * dir || a[1] - b[1];
        }).map((x) => x[0]);
      }
    }
    return rows;
  }

  function renderBody() {
    clear(tbody);
    clear(stateHost);
    clear(pager);
    if (state.error) {
      scroller.hidden = true;
      stateHost.appendChild(errorState({ error: state.error, onRetry: state.retry }));
      return;
    }
    if (state.loading) {
      scroller.hidden = true;
      stateHost.appendChild(skeletonTable(5, Math.min(columns.length, 6)));
      return;
    }
    const rows = getFiltered();
    if (!rows.length) {
      scroller.hidden = true;
      stateHost.appendChild(emptyState(state.rows.length ? emptyFiltered : empty));
      return;
    }
    scroller.hidden = false;
    const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
    if (state.page > pages) state.page = pages;
    const start = (state.page - 1) * state.pageSize;
    const slice = rows.slice(start, start + state.pageSize);
    for (const r of slice) {
      const tr = h('tr', { class: onRowClick ? 'is-clickable' : null, tabindex: onRowClick ? '0' : null, dataset: { key: String(rowKey(r)) } });
      if (onRowClick) {
        tr.addEventListener('click', (e) => { if (!e.target.closest('button, a, input, select, label')) onRowClick(r); });
        tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === tr) onRowClick(r); });
      }
      for (const c of columns) {
        const v = c.render ? c.render(r) : r[c.key];
        tr.appendChild(h('td', { class: cx(c.align && `align-${c.align}`, c.className) }, v == null || v === '' ? '—' : v));
      }
      tbody.appendChild(tr);
    }
    const sizeSel = h('select', { class: 'select select-sm', 'aria-label': 'Rows per page', value: String(state.pageSize),
      onChange: (e) => { state.pageSize = Number(e.target.value); state.page = 1; renderBody(); } },
    pageSizes.map((n) => h('option', { value: String(n) }, `${n} / page`)));
    pager.append(
      h('span', null, `${start + 1}–${start + slice.length} of ${rows.length}`),
      h('div', { class: 'pager-controls' },
        sizeSel,
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous page', disabled: state.page <= 1, onClick: () => { state.page--; renderBody(); } }, icon('chevron-left')),
        h('span', null, `Page ${state.page} of ${pages}`),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next page', disabled: state.page >= pages, onClick: () => { state.page++; renderBody(); } }, icon('chevron-right'))));
  }

  renderHead();
  renderBody();

  return {
    el: root,
    setRows(rows) {
      state.rows = rows || [];
      state.loading = false;
      state.error = null;
      refreshFilterOptions();
      renderBody();
    },
    setLoading() { state.loading = true; state.error = null; renderBody(); },
    setError(error, retry) { state.error = error; state.retry = retry || null; renderBody(); },
    getFilteredRows: getFiltered,
  };
}

function compare(x, y) {
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  if (typeof x === 'boolean' && typeof y === 'boolean') return Number(x) - Number(y);
  return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' });
}
