import { PATHS } from '../services/paths.js';
import { deleteUserData } from '../services/users.js';
import { normalizeUsers, normalizeRegistry, displayName, presenceLabel } from '../lib/model.js';
import { formatDate, formatDateTime, relativeTime, shortId, sdkLabel } from '../lib/format.js';
import { h } from '../components/dom.js';
import { pageHeader, iconButton, button } from '../components/controls.js';
import { createTable } from '../components/table.js';
import { presenceBadge } from '../components/badges.js';
import { userCell } from '../components/userCell.js';
import { confirmDialog } from '../components/modal.js';
import { checkboxControl } from '../components/form.js';
import { toastSuccess } from '../components/toast.js';
import { openRequestDialog } from '../components/requestDialog.js';
import { liveTable } from './shared.js';

const uniqueSorted = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

export function mount(root, { query }) {
  let users = [];
  let registry = [];

  const table = createTable({
    caption: 'Registered users and devices',
    searchPlaceholder: 'Search name, email, phone, ID, model…',
    initialQuery: query.q || '',
    initialSort: { key: 'createdAt', dir: 'desc' },
    rowKey: (u) => u.uid,
    onRowClick: (u) => { window.location.hash = `#/users/${encodeURIComponent(u.uid)}`; },
    empty: { icon: 'users', title: 'No users yet', message: 'Users and devices appear here when the Android app registers. See docs/ANDROID_INTEGRATION.md.' },
    filters: [
      { key: 'status', label: 'Status', allLabel: 'All statuses', initial: query.status || '',
        options: [{ value: 'online', label: 'Online' }, { value: 'offline', label: 'Offline' }, { value: 'nodevice', label: 'No device' }],
        test: (u, v) => (v === 'online' ? u.hasDevice && u.online : v === 'offline' ? u.hasDevice && !u.online : !u.hasDevice) },
      { key: 'android', label: 'Android', allLabel: 'All Android versions', options: (rows) => uniqueSorted(rows.map((u) => u.device.androidVersion)), test: (u, v) => u.device.androidVersion === v },
      { key: 'app', label: 'App version', allLabel: 'All app versions', options: (rows) => uniqueSorted(rows.map((u) => u.device.appVersion)), test: (u, v) => u.device.appVersion === v },
    ],
    columns: [
      { key: 'name', label: 'User Name', render: (u) => userCell(u, ''), sortValue: (u) => displayName(u).toLowerCase(), searchValue: (u) => u.name },
      { key: 'uid', label: 'User ID', render: (u) => h('span', { class: 'kbd-id', title: u.uid }, shortId(u.uid, 10)), sortValue: (u) => u.uid },
      { key: 'email', label: 'Email', render: (u) => u.email || h('span', { class: 'muted', title: 'No email (anonymous sign-in)' }, '—'), searchValue: (u) => u.email },
      { key: 'phone', label: 'Phone', render: (u) => u.phone || h('span', { class: 'muted' }, '—'), searchValue: (u) => u.phone },
      { key: 'deviceId', label: 'Device ID', render: (u) => (u.device.deviceId ? h('span', { class: 'kbd-id', title: u.device.deviceId }, shortId(u.device.deviceId, 10)) : ''), sortValue: (u) => u.device.deviceId },
      { key: 'model', label: 'Device Model', render: (u) => [u.device.manufacturer, u.device.model].filter(Boolean).join(' '), sortValue: (u) => `${u.device.manufacturer} ${u.device.model}`.trim() },
      { key: 'android', label: 'Android Version', render: (u) => u.device.androidVersion || sdkLabel(u.device.sdkInt), sortValue: (u) => u.device.sdkInt ?? u.device.androidVersion },
      { key: 'appVersion', label: 'App Version', render: (u) => u.device.appVersion, sortValue: (u) => u.device.appVersionCode ?? u.device.appVersion },
      { key: 'status', label: 'Status', render: presenceBadge, sortValue: presenceLabel },
      { key: 'lastActive', label: 'Last Active', render: (u) => h('span', { title: formatDateTime(u.lastActive) }, relativeTime(u.lastActive)), sortValue: (u) => u.lastActive, searchValue: () => '' },
      { key: 'createdAt', label: 'Registered', render: (u) => formatDate(u.createdAt), sortValue: (u) => u.createdAt, searchValue: () => '' },
      { key: 'actions', label: '', sortable: false, className: 'cell-actions', searchValue: () => '',
        render: (u) => h('span', null,
          iconButton('send', `Send request to ${displayName(u)}`, { disabled: !u.hasDevice, onClick: () => openRequestDialog({ users, registry, uid: u.uid }) }),
          iconButton('chevron-right', `Open ${displayName(u)}`, { onClick: () => { window.location.hash = `#/users/${encodeURIComponent(u.uid)}`; } }),
          iconButton('trash', `Delete data for ${displayName(u)}`, { danger: true, onClick: () => confirmDeleteUser(u) })) },
    ],
  });

  root.append(
    pageHeader({
      title: 'Users & Devices',
      subtitle: 'Everyone registered through the Android app, with their device details and live presence.',
      actions: [button('New request', { variant: 'primary', iconName: 'send', onClick: () => openRequestDialog({ users, registry }) })],
    }),
    table.el);

  return liveTable(table, { users: PATHS.users(), registry: PATHS.registry() }, (data) => {
    users = normalizeUsers(data.users);
    registry = normalizeRegistry(data.registry);
    table.setRows(users);
  });
}

/** Account deletion with type-to-confirm. Shared with the profile and settings views. */
export function confirmDeleteUser(user, { onDone } = {}) {
  const logs = checkboxControl({ label: 'Also delete this user’s admin audit-log entries' });
  return confirmDialog({
    title: `Delete data for ${displayName(user)}?`,
    message: 'This permanently deletes the user’s profile, device record, permission states, consent, telemetry, history and all requests. The Android app will need to register again. This cannot be undone.',
    extra: logs,
    confirmLabel: 'Delete data',
    requireText: 'DELETE',
    onConfirm: async () => {
      await deleteUserData(user.uid, { includeLogs: logs.input.checked });
      toastSuccess(`Deleted data for ${displayName(user)}.`);
      onDone?.();
    },
  });
}
