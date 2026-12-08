import { requireAdmin, signOut } from './services/auth.js';
import { listen, stopAllListeners } from './services/listeners.js';
import { startConnectionMonitor, serverNow } from './services/connection.js';
import { syncSettings } from './services/settings.js';
import { logActivity } from './services/logs.js';
import { toggleTheme, onThemeChange, resolvedTheme } from './services/theme.js';
import { PATHS, LOG_ACTIONS } from './services/paths.js';
import { flattenCommands, isCommandActive } from './lib/model.js';
import { h, replace } from './components/dom.js';
import { icon } from './components/icons.js';
import { createSidebar } from './components/sidebar.js';
import { toast } from './components/toast.js';
import { startRouter } from './router.js';
import { enableGlobalCardCollapse } from './components/cardCollapse.js';

const appEl = document.getElementById('app');

async function boot() {
  const admin = await requireAdmin();

  const handleSignOut = async () => {
    try { await logActivity(LOG_ACTIONS.ADMIN_SIGN_OUT, { summary: 'Signed out' }); } catch { /* offline: sign out anyway */ }
    stopAllListeners();
    await signOut();
    window.location.replace('index.html');
  };

  const sidebar = createSidebar({ appEl, admin, onSignOut: handleSignOut });
  const title = h('div', { class: 'topbar-title' }, '');
  const connPill = h('span', { class: 'conn-pill', 'aria-live': 'polite' }, h('span', { class: 'status-dot' }), 'Connecting…');
  const themeBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Toggle dark mode', title: 'Toggle dark mode', onClick: toggleTheme });
  const setThemeIcon = (t) => replace(themeBtn, icon(t === 'dark' ? 'sun' : 'moon'));
  setThemeIcon(resolvedTheme());
  onThemeChange(setThemeIcon);

  const menuBtn = h('button', { type: 'button', class: 'icon-btn menu-btn', 'aria-label': 'Open navigation', 'aria-controls': 'sidebar',
    onClick: () => appEl.classList.add('is-nav-open') }, icon('menu'));
  const banner = h('div', { class: 'offline-banner', role: 'status', hidden: true }, icon('wifi-off', { size: 16 }),
    'You are offline. Showing the last data received; changes will sync when the connection returns.');
  const outlet = h('main', { class: 'view', id: 'main', tabindex: '-1' });

  replace(appEl,
    h('a', { href: '#main', class: 'sr-only' }, 'Skip to content'),
    sidebar.el,
    h('div', { class: 'sidebar-scrim', onClick: () => appEl.classList.remove('is-nav-open') }),
    h('div', { class: 'main' },
      h('header', { class: 'topbar' }, menuBtn, title, h('div', { class: 'spacer' }), connPill, themeBtn),
      banner,
      outlet));
  appEl.removeAttribute('aria-busy');
  enableGlobalCardCollapse(outlet);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') appEl.classList.remove('is-nav-open'); });

  startConnectionMonitor((online) => {
    banner.hidden = online;
    replace(connPill, h('span', { class: online ? 'status-dot is-online' : 'status-dot' }), online ? 'Live' : 'Offline');
  });

  syncSettings();

  // Revoke the session immediately if this admin is disabled or removed.
  listen(PATHS.admin(admin.uid), (record) => {
    if (!record || record.status !== 'active') {
      toast('Your admin access was revoked.', { tone: 'danger' });
      stopAllListeners();
      signOut().finally(() => window.location.replace('index.html?reason=disabled'));
    }
  });

  // Pending-request badge in the sidebar (shares the commands listener with views).
  listen(PATHS.commands(), (raw) => {
    const now = serverNow();
    sidebar.setCount('pendingRequests', flattenCommands(raw).filter((c) => isCommandActive(c, now)).length);
  }, () => sidebar.setCount('pendingRequests', 0));

  startRouter({
    outlet,
    onRoute: (route) => {
      sidebar.setActive(route.nav);
      title.textContent = route.title;
      document.title = `${route.title} · apkat Admin`;
    },
  });
}

boot().catch((err) => {
  console.error(err);
  replace(appEl, h('div', { class: 'auth-page' }, h('div', { class: 'card card-pad stack', role: 'alert' },
    h('h1', null, 'The dashboard could not start'),
    h('p', { class: 'muted' }, err?.message || 'Unknown error'),
    h('button', { type: 'button', class: 'btn btn-primary', onClick: () => window.location.reload() }, 'Reload'))));
});
