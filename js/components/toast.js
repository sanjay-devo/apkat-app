import { h } from './dom.js';

let region = null;

function ensureRegion() {
  if (!region) {
    region = h('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(region);
  }
  return region;
}

/** Shows a toast. tone: neutral | success | danger | warning | info. Returns a dismiss function. */
export function toast(message, { tone = 'neutral', duration = 4000, action = null } = {}) {
  let timer = null;
  const dismiss = () => {
    clearTimeout(timer);
    el.classList.remove('is-visible');
    setTimeout(() => el.remove(), 220);
  };
  const el = h('div', { class: `toast toast-${tone}` },
    h('span', { class: 'toast-dot', 'aria-hidden': 'true' }),
    h('span', { class: 'toast-msg' }, message),
    action ? h('button', { class: 'toast-action', type: 'button', onClick: () => { action.onClick(); dismiss(); } }, action.label) : null,
    h('button', { class: 'toast-close', type: 'button', 'aria-label': 'Dismiss notification', onClick: dismiss }, '×'));
  ensureRegion().appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-visible'));
  timer = setTimeout(dismiss, duration);
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => { timer = setTimeout(dismiss, 2000); });
  return dismiss;
}

export const toastSuccess = (m) => toast(m, { tone: 'success' });
export const toastError = (m) => toast(m, { tone: 'danger', duration: 7000 });

/** Human-readable message for Firebase and generic errors. */
export function errorMessage(err) {
  const text = `${err?.code || ''} ${err?.message || ''}`;
  if (/permission[_ -]?denied/i.test(text)) return 'Permission denied by the database security rules.';
  if (/network|unavailable|disconnected|offline/i.test(text)) return 'Network problem. Check your connection and try again.';
  return err?.message || 'Something went wrong.';
}
