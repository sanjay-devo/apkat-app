import { h } from './dom.js';
import { icon } from './icons.js';
import { toastError, errorMessage } from './toast.js';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let openCount = 0;

/**
 * Accessible modal dialog with focus trap, Escape to close and busy states.
 * actions: [{ label, variant, onClick(api) }]. Return false from onClick to keep
 * the dialog open; a thrown error is shown as a toast and keeps it open.
 */
export function openModal({ title, description = '', body, actions = [], size = 'md', onClose = null, dismissible = true }) {
  const previousFocus = document.activeElement;
  const titleId = `modal-title-${Math.random().toString(36).slice(2, 9)}`;
  let busy = false;
  let closed = false;

  const footer = h('div', { class: 'modal-footer' });
  const dialog = h('div', { class: `modal modal-${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'modal-header' },
      h('h2', { class: 'modal-title', id: titleId }, title),
      dismissible ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close dialog', onClick: () => close() }, icon('x')) : null),
    description ? h('p', { class: 'modal-desc' }, description) : null,
    h('div', { class: 'modal-body' }, body),
    footer);
  const overlay = h('div', { class: 'modal-overlay' }, dialog);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay && dismissible && !busy) close(); });

  const api = { close, setBusy, dialog };
  const buttons = actions.map((a) => {
    const btn = h('button', { type: a.submit ? 'submit' : 'button', class: `btn btn-${a.variant || 'secondary'}` }, a.label);
    btn.addEventListener('click', async () => {
      if (busy) return;
      if (!a.onClick) { close(); return; }
      setBusy(true, btn);
      try {
        const result = await a.onClick(api);
        if (result !== false) close();
      } catch (err) {
        if (!err?.silent) toastError(errorMessage(err));
      } finally {
        if (!closed) setBusy(false, btn);
      }
    });
    footer.appendChild(btn);
    return { btn, def: a };
  });

  function setBusy(value, activeBtn = null) {
    busy = value;
    for (const { btn } of buttons) {
      btn.disabled = value;
      btn.classList.toggle('is-busy', value && btn === activeBtn);
    }
  }

  function onKey(e) {
    if (e.key === 'Escape' && dismissible && !busy) { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {
      const items = [...dialog.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    openCount = Math.max(0, openCount - 1);
    if (!openCount) document.body.classList.remove('modal-open');
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    onClose?.();
  }

  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(overlay);
  document.body.classList.add('modal-open');
  openCount++;
  requestAnimationFrame(() => {
    const target = dialog.querySelector('[autofocus]') || dialog.querySelector('.modal-body ' + FOCUSABLE) || buttons[buttons.length - 1]?.btn;
    target?.focus();
  });
  api.buttons = buttons.map((b) => b.btn);
  return api;
}

/**
 * Confirmation dialog. Resolves true when confirmed.
 * With `requireText`, the user must type that exact text to enable Confirm.
 * With `onConfirm`, the async action runs inside the dialog (busy state, errors keep it open).
 */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', tone = 'danger', requireText = '', extra = null, onConfirm = null }) {
  return new Promise((resolve) => {
    let confirmed = false;
    const input = requireText
      ? h('input', { class: 'input', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': `Type ${requireText} to confirm` })
      : null;
    const body = h('div', { class: 'stack' },
      message ? h('p', { class: 'small' }, message) : null,
      extra,
      input ? h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Type ', h('code', null, requireText), ' to confirm'), input) : null);
    const modal = openModal({
      title,
      body,
      size: 'sm',
      onClose: () => resolve(confirmed),
      actions: [
        { label: 'Cancel', variant: 'secondary' },
        { label: confirmLabel, variant: tone === 'danger' ? 'danger' : 'primary', onClick: async (api) => {
          if (onConfirm) await onConfirm(api);
          confirmed = true;
        } },
      ],
    });
    if (input) {
      const confirmBtn = modal.buttons[1];
      confirmBtn.disabled = true;
      input.addEventListener('input', () => { confirmBtn.disabled = input.value.trim() !== requireText; });
    }
  });
}
