import { PATHS } from '../services/paths.js';
import {
  REGISTRY_FIELDS, DEFAULT_ENTRY_VALUES, createEntry, updateEntry, setEnabled, setArchived, deleteEntry,
  moveEntry, seedDefaults, importEntries, exportRegistryJson,
} from '../services/registry.js';
import { normalizeRegistry, registryStatus, slugify, parseRegistryImport, planSeed, byDisplayOrder } from '../lib/model.js';
import { humanize, formatDateTime } from '../lib/format.js';
import { readOnce } from '../services/db.js';
import { h, downloadFile } from '../components/dom.js';
import { icon, hasIcon } from '../components/icons.js';
import { pageHeader, button, iconButton, switchControl, withBusy } from '../components/controls.js';
import { createTable } from '../components/table.js';
import { statusBadge, tag } from '../components/badges.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { schemaForm, checkboxControl } from '../components/form.js';
import { notice } from '../components/feedback.js';
import { toastSuccess, toast } from '../components/toast.js';
import { liveTable } from './shared.js';

/**
 * Permission Registry management. Every control here is generated from the
 * registry data and the REGISTRY_FIELDS schema; nothing names a permission.
 */
export function mount(root) {
  let registry = [];

  const seedBtn = button('Seed defaults', { variant: 'secondary', iconName: 'layers' });
  seedBtn.addEventListener('click', () => withBusy(seedBtn, runSeed));

  const table = createTable({
    caption: 'Permission registry',
    searchPlaceholder: 'Search name, ID, category, Android identifier…',
    initialSort: { key: 'order', dir: 'asc' },
    rowKey: (e) => e.permissionId,
    pageSize: 25,
    empty: {
      icon: 'shield', title: 'The registry is empty',
      message: 'Seed the default definitions or add your own. Every entry automatically appears on user permission screens, requests and reports.',
      action: { label: 'Seed defaults', onClick: () => withBusy(seedBtn, runSeed) },
    },
    filters: [
      { key: 'status', label: 'Status', allLabel: 'All, including archived', initial: 'CURRENT',
        options: [{ value: 'CURRENT', label: 'Active and disabled' }, { value: 'ACTIVE', label: 'Active' }, { value: 'DISABLED', label: 'Disabled' }, { value: 'ARCHIVED', label: 'Archived' }],
        test: (e, v) => (v === 'CURRENT' ? !e.archived : registryStatus(e) === v) },
      { key: 'category', label: 'Category', allLabel: 'All categories', options: (rows) => [...new Set(rows.map((e) => e.category))].sort(), test: (e, v) => e.category === v },
      { key: 'risk', label: 'Risk', allLabel: 'All risk levels', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((r) => ({ value: r, label: humanize(r) })), test: (e, v) => e.riskLevel === v },
    ],
    columns: [
      { key: 'order', label: 'Order', sortValue: (e) => e.displayOrder, searchValue: () => '',
        render: (e) => h('span', { class: 'order-btns' },
          iconButton('chevron-up', `Move ${e.name} up`, { disabled: e.archived, onClick: () => move(e, -1) }),
          iconButton('chevron-down', `Move ${e.name} down`, { disabled: e.archived, onClick: () => move(e, 1) })) },
      { key: 'name', label: 'Permission', sortValue: (e) => e.name.toLowerCase(), searchValue: (e) => `${e.name} ${e.permissionId} ${e.description}`,
        render: (e) => h('div', { class: 'user-cell' },
          h('span', { class: 'perm-icon', style: { width: '32px', height: '32px' }, 'aria-hidden': 'true' }, hasIcon(e.icon) ? icon(e.icon, { size: 16 }) : (e.name[0] || '?').toUpperCase()),
          h('div', { class: 'user-cell-text' }, h('span', { class: 'truncate' }, e.name), h('span', { class: 'caption kbd-id' }, e.permissionId))) },
      { key: 'category', label: 'Category' },
      { key: 'androidPermission', label: 'Android identifier', render: (e) => (e.androidPermission ? h('span', { class: 'kbd-id', title: e.androidPermission }, e.androidPermission.replace(/^android\.permission\./, '')) : '') },
      { key: 'type', label: 'Type', sortValue: (e) => e.permissionType, render: (e) => h('span', { class: 'row', style: { gap: '4px' } }, tag(humanize(e.permissionType)), e.requiresSpecialSettings ? tag('Special settings') : null) },
      { key: 'risk', label: 'Risk', sortValue: (e) => ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].indexOf(e.riskLevel), render: (e) => statusBadge('risk', e.riskLevel, { dot: false }) },
      { key: 'enabled', label: 'Enabled', sortValue: (e) => (e.archived ? 2 : e.enabled ? 0 : 1), searchValue: () => '',
        render: (e) => (e.archived ? statusBadge('registry', 'ARCHIVED')
          : switchControl({ checked: e.enabled, srLabel: `Enable ${e.name}`, onChange: async (on) => { await setEnabled(e, on); toastSuccess(`${e.name} ${on ? 'enabled' : 'disabled'}.`); } })) },
      { key: 'actions', label: '', sortable: false, className: 'cell-actions', searchValue: () => '',
        render: (e) => h('span', null,
          iconButton('edit', `Edit ${e.name}`, { onClick: () => openEditor(e) }),
          e.archived
            ? iconButton('restore', `Restore ${e.name}`, { onClick: () => archive(e, false) })
            : iconButton('archive', `Archive ${e.name}`, { onClick: () => archive(e, true) }),
          iconButton('trash', `Delete ${e.name}`, { danger: true, onClick: () => remove(e) })) },
    ],
  });

  const importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  importInput.addEventListener('change', () => { const f = importInput.files?.[0]; importInput.value = ''; if (f) openImport(f); });

  root.append(
    pageHeader({
      title: 'Permission Management',
      subtitle: 'The permission registry. Entries here drive every permission screen, request and report, with no code changes.',
      actions: [
        seedBtn,
        button('Import', { variant: 'secondary', iconName: 'upload', onClick: () => importInput.click() }),
        button('Export', { variant: 'secondary', iconName: 'download', onClick: () => downloadFile(`permission-registry-${new Date().toISOString().slice(0, 10)}.json`, exportRegistryJson(registry)) }),
        button('Add permission', { variant: 'primary', iconName: 'plus', onClick: () => openEditor(null) }),
      ],
    }),
    h('div', { class: 'stack' },
      notice('Registry entries describe permissions your Android app may ask for. They are not guarantees of availability on every Android version; use Min/Max SDK to scope them. Enabling an entry here never grants anything on a device.', { tone: 'info' }),
      table.el),
    importInput);

  const unsub = liveTable(table, { registry: PATHS.registry() }, (data) => {
    registry = normalizeRegistry(data.registry);
    table.setRows(registry);
  });

  /* ------------------------------------------------------------ actions */

  async function runSeed() {
    const res = await seedDefaults();
    if (res.written) toastSuccess(`Added ${res.written} default ${res.written === 1 ? 'entry' : 'entries'}${res.skipped ? `; ${res.skipped} already existed` : ''}.`);
    else toast(`All default entries already exist (${res.skipped}). Nothing was changed.`);
  }

  async function move(e, dir) {
    const moved = await moveEntry(registry, e, dir);
    if (!moved) toast(dir < 0 ? 'Already first.' : 'Already last.');
  }

  function archive(e, value) {
    if (!value) return setArchived(e, false).then(() => toastSuccess(`${e.name} restored.`));
    return confirmDialog({
      title: `Archive ${e.name}?`,
      message: 'Archived entries are hidden from user permission screens and new requests. Device-reported data is kept, and you can restore the entry at any time.',
      confirmLabel: 'Archive',
      tone: 'primary',
      onConfirm: async () => { await setArchived(e, true); toastSuccess(`${e.name} archived.`); },
    });
  }

  function remove(e) {
    return confirmDialog({
      title: `Delete ${e.name} permanently?`,
      message: `This removes “${e.permissionId}” from the registry. It disappears from every screen. Device-reported statuses stored under this ID stay with each user. Prefer Archive if you might need it again.`,
      confirmLabel: 'Delete permanently',
      requireText: e.permissionId,
      onConfirm: async () => { await deleteEntry(e); toastSuccess(`${e.name} deleted.`); },
    });
  }

  function openEditor(entry) {
    const isNew = !entry;
    const nextOrder = (registry.filter((x) => !x.archived).sort(byDisplayOrder).at(-1)?.displayOrder ?? 0) + 10;
    const values = isNew ? { ...DEFAULT_ENTRY_VALUES, consentRequired: true, displayOrder: nextOrder } : { ...entry, dataSchema: entry.dataSchema ? JSON.stringify(entry.dataSchema, null, 2) : '' };
    const categories = [...new Set(registry.map((e) => e.category))].sort();
    const form = schemaForm(REGISTRY_FIELDS, values, { isNew, datalists: { categories } });

    if (isNew) {
      let idTouched = false;
      form.controls.permissionId.addEventListener('input', () => { idTouched = true; });
      form.controls.name.addEventListener('input', () => { if (!idTouched) form.controls.permissionId.value = slugify(form.controls.name.value); });
    }

    openModal({
      title: isNew ? 'Add permission' : `Edit ${entry.name}`,
      description: isNew ? 'New entries appear across the dashboard immediately.' : `ID: ${entry.permissionId} · last updated ${formatDateTime(entry.updatedAt)}`,
      body: form.el,
      size: 'lg',
      actions: [
        { label: 'Cancel', variant: 'secondary' },
        { label: isNew ? 'Add permission' : 'Save changes', variant: 'primary', onClick: async () => {
          const v = form.getValues();
          try {
            if (isNew) await createEntry(v, new Set(registry.map((e) => e.permissionId)));
            else await updateEntry(entry, v);
          } catch (err) {
            if (err.fieldErrors) { form.setErrors(err.fieldErrors); return false; }
            throw err;
          }
          toastSuccess(isNew ? `${v.name} added.` : `${v.name} saved.`);
          return true;
        } },
      ],
    });
  }

  async function openImport(file) {
    let list;
    try {
      list = parseRegistryImport(await file.text());
    } catch {
      toast('That file is not valid JSON.', { tone: 'danger' });
      return;
    }
    const existing = (await readOnce(PATHS.registry())) || {};
    const plan = planSeed(existing, list);
    const overwrite = checkboxControl({ label: `Overwrite the ${plan.present.length} existing ${plan.present.length === 1 ? 'entry' : 'entries'} with the file’s values` });
    if (!plan.present.length) overwrite.hidden = true;
    openModal({
      title: 'Import permissions',
      description: file.name,
      body: h('div', { class: 'stack' },
        h('dl', { class: 'dl' },
          h('dt', null, 'New entries'), h('dd', null, String(plan.missing.length)),
          h('dt', null, 'Already in registry'), h('dd', null, String(plan.present.length)),
          h('dt', null, 'Invalid (skipped)'), h('dd', null, plan.invalid.length ? plan.invalid.map((x) => x.item.permissionId || '(no id)').join(', ') : '0')),
        overwrite),
      actions: [
        { label: 'Cancel', variant: 'secondary' },
        { label: 'Import', variant: 'primary', onClick: async () => {
          const res = await importEntries(list, { overwrite: overwrite.input.checked });
          toastSuccess(res.written ? `Imported ${res.written} ${res.written === 1 ? 'entry' : 'entries'}.` : 'Nothing to import.');
        } },
      ],
    });
  }

  return unsub;
}
