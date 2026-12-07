import { h } from './dom.js';
import { icon } from './icons.js';
import { errorMessage } from './toast.js';

/* ---------- Skeletons ---------- */

export function skeletonLine(width = '100%', height = 14) {
  return h('span', { class: 'skeleton skeleton-line', style: { width, height: `${height}px` } });
}

export function skeletonTable(rows = 5, cols = 5) {
  return h('div', { class: 'skeleton-table', 'aria-busy': 'true', 'aria-label': 'Loading' },
    Array.from({ length: rows }, () => h('div', { class: 'skeleton-row', style: { gridTemplateColumns: `repeat(${cols}, 1fr)` } },
      Array.from({ length: cols }, (_, i) => skeletonLine(i === 0 ? '80%' : '60%')))));
}

export function skeletonStats(count = 6) {
  return h('div', { class: 'stats', 'aria-busy': 'true', 'aria-label': 'Loading' },
    Array.from({ length: count }, () => h('div', { class: 'stat' }, skeletonLine('60%', 12), skeletonLine('40%', 30))));
}

export function skeletonCards(count = 6) {
  return h('div', { class: 'grid grid-cards', 'aria-busy': 'true', 'aria-label': 'Loading' },
    Array.from({ length: count }, () => h('div', { class: 'card perm-card' },
      skeletonLine('50%', 18), skeletonLine('90%'), skeletonLine('70%'), skeletonLine('100%', 40))));
}

export function skeletonPage() {
  return h('div', { class: 'view-loading' }, skeletonLine('220px', 28), skeletonStats(4), h('div', { class: 'card' }, skeletonTable(6, 5)));
}

/* ---------- Empty and error states ---------- */

export function emptyState({ icon: iconName = 'inbox', title = 'Nothing here yet', message = '', action = null } = {}) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-icon' }, icon(iconName, { size: 22 })),
    h('div', { class: 'empty-title' }, title),
    message ? h('p', { class: 'empty-msg' }, message) : null,
    action ? h('button', { type: 'button', class: `btn btn-${action.variant || 'primary'}`, onClick: action.onClick }, action.label) : null);
}

export function errorState({ error, title = 'Could not load data', onRetry = null } = {}) {
  return h('div', { class: 'empty is-error', role: 'alert' },
    h('div', { class: 'empty-icon' }, icon('alert', { size: 22 })),
    h('div', { class: 'empty-title' }, title),
    h('p', { class: 'empty-msg' }, errorMessage(error)),
    onRetry ? h('button', { type: 'button', class: 'btn btn-secondary', onClick: onRetry }, icon('refresh', { size: 16 }), 'Retry') : null);
}

export function notice(message, { tone = 'neutral', iconName = 'info' } = {}) {
  return h('div', { class: `notice notice-${tone}` }, icon(iconName, { size: 18 }), h('div', null, message));
}
