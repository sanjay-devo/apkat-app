import { h, cx } from './dom.js';
import { icon } from './icons.js';
import { toastError, errorMessage } from './toast.js';

/**
 * Switch bound to an async action. Shows a pending state while the write is in
 * flight and reverts if it fails, so the UI never claims a change that did not happen.
 */
export function switchControl({ checked = false, label, srLabel = '', disabled = false, onChange }) {
  const input = h('input', { type: 'checkbox', role: 'switch', checked, disabled, 'aria-label': srLabel || null });
  const el = h('label', { class: 'switch' }, input, h('span', { class: 'switch-track', 'aria-hidden': 'true' }), label ? h('span', null, label) : null);
  input.addEventListener('change', async () => {
    const next = input.checked;
    el.classList.add('is-pending');
    input.disabled = true;
    try {
      await onChange(next);
    } catch (err) {
      input.checked = !next;
      toastError(errorMessage(err));
    } finally {
      el.classList.remove('is-pending');
      input.disabled = disabled;
    }
  });
  return el;
}

/** Pill tabs. items: [{ id, label }]. */
export function tabs({ items, active, onChange, label = 'Sections' }) {
  const buttons = new Map();
  const el = h('div', { class: 'tabs', role: 'tablist', 'aria-label': label });
  for (const item of items) {
    const b = h('button', { type: 'button', class: 'tab', role: 'tab', id: `tab-${item.id}`, 'aria-selected': String(item.id === active), tabindex: item.id === active ? '0' : '-1' }, item.label);
    b.addEventListener('click', () => select(item.id, true));
    b.addEventListener('keydown', (e) => {
      const ids = items.map((i) => i.id);
      const idx = ids.indexOf(item.id);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const next = ids[(idx + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
        select(next, true);
        buttons.get(next).focus();
      }
    });
    buttons.set(item.id, b);
    el.appendChild(b);
  }
  function select(id, notify) {
    for (const [bid, b] of buttons) {
      b.setAttribute('aria-selected', String(bid === id));
      b.tabIndex = bid === id ? 0 : -1;
    }
    if (notify) onChange?.(id);
  }
  return { el, select: (id) => select(id, false) };
}

/** Segmented control for a small set of exclusive options. */
export function segmented({ options, value, onChange, label }) {
  const el = h('div', { class: 'segmented', role: 'group', 'aria-label': label });
  const btns = options.map((o) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(o.value === value) }, o.icon ? icon(o.icon, { size: 16 }) : null, o.label);
    b.addEventListener('click', () => {
      btns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onChange(o.value);
    });
    el.appendChild(b);
    return b;
  });
  return el;
}

export function pageHeader({ title, subtitle = '', actions = [], back = null }) {
  return h('div', { class: 'page-header' },
    h('div', { class: 'page-header-text' },
      back ? h('a', { class: 'breadcrumb', href: back.href }, icon('arrow-left', { size: 14 }), back.label) : null,
      h('h1', null, title),
      subtitle ? h('p', null, subtitle) : null),
    actions.length ? h('div', { class: 'page-header-actions' }, actions) : null);
}

export function button(label, { variant = 'secondary', iconName = '', size = '', onClick, type = 'button', disabled = false, title = '' } = {}) {
  return h('button', { type, class: cx('btn', `btn-${variant}`, size && `btn-${size}`), onClick, disabled, title: title || null },
    iconName ? icon(iconName, { size: 16 }) : null, label);
}

export function iconButton(iconName, label, { onClick, danger = false, disabled = false, size = 'sm' } = {}) {
  return h('button', { type: 'button', class: cx('icon-btn', size === 'sm' && 'icon-btn-sm', danger && 'danger'), 'aria-label': label, title: label, onClick, disabled }, icon(iconName, { size: 16 }));
}

/** Runs an async action on a button with a busy spinner; errors become toasts. */
export async function withBusy(btn, fn) {
  if (btn.disabled) return undefined;
  btn.disabled = true;
  btn.classList.add('is-busy');
  try {
    return await fn();
  } catch (err) {
    toastError(errorMessage(err));
    return undefined;
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-busy');
  }
}
