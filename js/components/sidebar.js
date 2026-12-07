import { h } from './dom.js';
import { icon } from './icons.js';
import { initials } from '../lib/format.js';

/** Dashboard navigation (app sections, not permissions). */
export const NAV_ITEMS = Object.freeze([
  { id: 'overview', label: 'Overview', icon: 'grid', href: '#/overview' },
  { id: 'users', label: 'Users & Devices', icon: 'users', href: '#/users' },
  { id: 'permissions', label: 'Permission Management', icon: 'shield', href: '#/permissions' },
  { id: 'monitoring', label: 'Device Monitoring', icon: 'activity', href: '#/monitoring' },
  { id: 'requests', label: 'Permission Requests', icon: 'send', href: '#/requests', countKey: 'pendingRequests' },
  { id: 'logs', label: 'Activity Logs', icon: 'list', href: '#/logs' },
  { id: 'settings', label: 'Admin Settings', icon: 'sliders', href: '#/settings' },
]);

const COLLAPSE_KEY = 'apkat.sidebarCollapsed';

export function createSidebar({ appEl, admin, onSignOut }) {
  const rows = new Map();
  const counts = new Map();

  const collapseBtn = h('button', { type: 'button', class: 'icon-btn sidebar-collapse', 'aria-label': 'Collapse sidebar', title: 'Collapse sidebar' }, icon('sidebar'));
  const nav = h('nav', { class: 'sidebar-nav', 'aria-label': 'Main' });
  for (const item of NAV_ITEMS) {
    const count = item.countKey ? h('span', { class: 'nav-count', hidden: true }) : null;
    if (count) counts.set(item.countKey, count);
    const a = h('a', { class: 'nav-row', href: item.href, title: item.label, dataset: { nav: item.id } },
      icon(item.icon), h('span', { class: 'nav-label' }, item.label), count);
    a.addEventListener('click', () => appEl.classList.remove('is-nav-open'));
    rows.set(item.id, a);
    nav.appendChild(a);
  }

  const el = h('aside', { class: 'sidebar', id: 'sidebar', 'aria-label': 'Sidebar' },
    h('div', { class: 'sidebar-brand' },
      h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, icon('smartphone', { size: 16 })),
      h('span', { class: 'brand-text' }, h('span', { class: 'brand-name' }, 'apkat'), h('span', { class: 'brand-sub' }, 'Device Management')),
      collapseBtn),
    nav,
    h('div', { class: 'sidebar-footer' },
      h('div', { class: 'sidebar-account', title: admin.email },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(admin.name || admin.email, 'A')),
        h('span', { class: 'sidebar-account-text user-cell-text' },
          h('span', { class: 'small truncate' }, admin.name || 'Administrator'),
          h('span', { class: 'caption' }, admin.email))),
      h('button', { type: 'button', class: 'nav-row', style: { border: '0', background: 'none', width: '100%', textAlign: 'left' }, onClick: onSignOut, title: 'Sign out' },
        icon('logout'), h('span', { class: 'nav-label' }, 'Sign out'))));

  const setCollapsed = (v) => {
    appEl.classList.toggle('is-collapsed', v);
    collapseBtn.setAttribute('aria-label', v ? 'Expand sidebar' : 'Collapse sidebar');
    collapseBtn.title = v ? 'Expand sidebar' : 'Collapse sidebar';
    localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0');
  };
  collapseBtn.addEventListener('click', () => setCollapsed(!appEl.classList.contains('is-collapsed')));
  setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');

  return {
    el,
    setActive(id) {
      for (const [rid, a] of rows) {
        if (rid === id) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
    },
    setCount(key, n) {
      const c = counts.get(key);
      if (!c) return;
      c.hidden = !n;
      c.textContent = n > 99 ? '99+' : String(n || '');
      c.setAttribute('aria-label', `${n} pending`);
    },
  };
}
