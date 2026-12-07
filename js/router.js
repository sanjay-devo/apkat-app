import { h, clear, replace } from './components/dom.js';
import { skeletonPage, errorState } from './components/feedback.js';

/**
 * Hash router. Each view module exports mount(container, ctx) and returns an
 * unmount function that releases its listeners, so navigating never leaves
 * stale subscriptions behind.
 */
export const ROUTES = Object.freeze([
  { pattern: /^\/overview$/, view: 'overview', nav: 'overview', title: 'Overview' },
  { pattern: /^\/users$/, view: 'users', nav: 'users', title: 'Users & Devices' },
  { pattern: /^\/users\/([^/]+)(?:\/([a-z-]+))?$/, view: 'userProfile', nav: 'users', title: 'User profile', params: ['uid', 'tab'] },
  { pattern: /^\/permissions$/, view: 'permissions', nav: 'permissions', title: 'Permission Management' },
  { pattern: /^\/monitoring$/, view: 'monitoring', nav: 'monitoring', title: 'Device Monitoring' },
  { pattern: /^\/requests$/, view: 'requests', nav: 'requests', title: 'Permission Requests' },
  { pattern: /^\/logs$/, view: 'logs', nav: 'logs', title: 'Activity Logs' },
  { pattern: /^\/settings$/, view: 'settings', nav: 'settings', title: 'Admin Settings' },
]);

export function parseHash(hash = window.location.hash) {
  const raw = hash.replace(/^#/, '') || '/overview';
  const [path, queryString = ''] = raw.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(queryString)) };
}

export function startRouter({ outlet, onRoute }) {
  let unmount = null;
  let token = 0;

  async function render() {
    const { path, query } = parseHash();
    const route = ROUTES.find((r) => r.pattern.test(path));
    if (!route) { window.location.replace('#/overview'); return; }
    const match = path.match(route.pattern);
    const params = {};
    (route.params || []).forEach((name, i) => { if (match[i + 1]) params[name] = decodeURIComponent(match[i + 1]); });

    if (unmount) { try { unmount(); } catch (err) { console.error(err); } }
    unmount = null;
    const mine = ++token;
    replace(outlet, skeletonPage());
    onRoute?.(route, params);

    try {
      const mod = await import(`./views/${route.view}.js`);
      if (mine !== token) return;
      clear(outlet);
      const container = h('div');
      outlet.appendChild(container);
      const result = mod.mount(container, { params, query, reload: render });
      unmount = typeof result === 'function' ? result : null;
      window.scrollTo(0, 0);
    } catch (err) {
      console.error(err);
      if (mine !== token) return;
      replace(outlet, errorState({ error: err, title: 'This page failed to load', onRetry: render }));
    }
  }

  window.addEventListener('hashchange', render);
  render();
  return { reload: render };
}
