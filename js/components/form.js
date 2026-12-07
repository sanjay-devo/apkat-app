import { h, cx } from './dom.js';
import { icon, REGISTRY_ICON_NAMES } from './icons.js';

let uid = 0;
const nextId = (p) => `${p}-${++uid}`;

/** Labelled field wrapper with help and error text, wired with aria attributes. */
export function field({ label, control, help = '', span = 1, required = false }) {
  const id = control.id || nextId('f');
  control.id = id;
  const helpEl = help ? h('div', { class: 'field-help', id: `${id}-help` }, help) : null;
  const errorEl = h('div', { class: 'field-error', id: `${id}-error`, 'aria-live': 'polite' });
  control.setAttribute('aria-describedby', [helpEl && `${id}-help`, `${id}-error`].filter(Boolean).join(' '));
  const isCheck = control.classList?.contains('check');
  const wrap = h('div', { class: cx('field', span === 2 && 'span-2') },
    isCheck ? null : h('label', { class: 'field-label', for: id }, label, required ? h('span', { 'aria-hidden': 'true' }, ' *') : null),
    control, helpEl, errorEl);
  return {
    el: wrap,
    setError(msg) {
      errorEl.textContent = msg || '';
      const target = isCheck ? control.querySelector('input') : control;
      if (target?.setAttribute) target.setAttribute('aria-invalid', msg ? 'true' : 'false');
    },
  };
}

export function selectControl({ options, value = '', ...props }) {
  return h('select', { class: 'select', ...props, value },
    options.map((o) => (typeof o === 'object'
      ? h('option', { value: o.value, disabled: o.disabled || null }, o.label)
      : h('option', { value: o }, o))));
}

export function checkboxControl({ label, checked = false, ...props }) {
  const input = h('input', { type: 'checkbox', ...props, checked });
  const el = h('label', { class: 'check' }, input, h('span', null, label));
  el.input = input;
  return el;
}

/** Monochrome icon picker over the generic icon set. */
export function iconPicker({ value = '', onChange }) {
  let current = value;
  const wrap = h('div', { class: 'icon-picker', role: 'group', 'aria-label': 'Icon' });
  const buttons = REGISTRY_ICON_NAMES.map((name) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(name === current), 'aria-label': name, title: name }, icon(name));
    b.addEventListener('click', () => {
      current = name;
      buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onChange?.(name);
    });
    wrap.appendChild(b);
    return b;
  });
  wrap.getValue = () => current;
  return wrap;
}

/**
 * Generic form built from a field schema: [{key,label,type,options,help,...}].
 * Supported types: text, textarea, number, select, checkbox, icon.
 * Returns { el, getValues(), setErrors(errors) }.
 */
export function schemaForm(schema, values = {}, { isNew = true, datalists = {} } = {}) {
  const controls = {};
  const fields = {};
  const lists = [];
  const grid = h('div', { class: 'form-grid' });
  for (const f of schema) {
    let control;
    const v = values[f.key];
    const disabled = f.createOnly && !isNew;
    switch (f.type) {
      case 'textarea':
        control = h('textarea', { class: 'textarea', maxlength: f.maxLength || null, value: v ?? '' });
        break;
      case 'number':
        control = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: f.min ?? null, max: f.max ?? null, step: '1', value: v ?? '' });
        break;
      case 'select':
        control = selectControl({ options: f.options, value: v ?? f.options[0] });
        break;
      case 'checkbox':
        control = checkboxControl({ label: f.label, checked: v === true });
        break;
      case 'icon':
        control = iconPicker({ value: v || '' });
        break;
      default: {
        const listId = f.datalist ? nextId('dl') : null;
        control = h('input', { class: cx('input', f.mono && 'mono'), type: 'text', maxlength: f.maxLength || null, value: v ?? '', list: listId, autocomplete: 'off', spellcheck: f.mono ? 'false' : null });
        if (listId) lists.push(h('datalist', { id: listId }, (datalists[f.datalist] || []).map((o) => h('option', { value: o }))));
      }
    }
    if (disabled) control.disabled = true;
    controls[f.key] = control;
    const fd = field({ label: f.label, control, help: f.help, span: f.span || (f.type === 'textarea' ? 2 : 1), required: f.required && !disabled });
    fields[f.key] = fd;
    grid.appendChild(fd.el);
  }
  const el = h('form', { class: 'stack', novalidate: true, onSubmit: (e) => e.preventDefault() }, grid, lists);
  return {
    el,
    controls,
    getValues() {
      const out = {};
      for (const f of schema) {
        const c = controls[f.key];
        if (f.type === 'checkbox') out[f.key] = c.input.checked;
        else if (f.type === 'icon') out[f.key] = c.getValue();
        else out[f.key] = typeof c.value === 'string' ? c.value.trim() : c.value;
      }
      return out;
    },
    setErrors(errors = {}) {
      let first = null;
      for (const [k, fd] of Object.entries(fields)) {
        fd.setError(errors[k]);
        if (errors[k] && !first) first = controls[k];
      }
      (first?.input || first)?.focus?.();
    },
  };
}
