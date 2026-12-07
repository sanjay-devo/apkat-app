import { PATHS, COMMAND_STATUS, COMMAND_TYPE_LABELS } from '../services/paths.js';
import { serverNow } from '../services/connection.js';
import { cancelCommand, expireCommands } from '../services/commands.js';
import {
  normalizeUsers, normalizeRegistry, flattenCommands, effectiveCommandStatus, isCommandActive, overdueCommands, registryById,
  displayName,
} from '../lib/model.js';
import { formatDateTime, relativeTime, humanize } from '../lib/format.js';
import { h } from '../components/dom.js';
import { pageHeader, button, iconButton, withBusy } from '../components/controls.js';
import { createTable } from '../components/table.js';
import { statusBadge } from '../components/badges.js';
import { userRef } from '../components/userCell.js';
import { confirmDialog } from '../components/modal.js';
import { notice } from '../components/feedback.js';
import { toastSuccess, toast } from '../components/toast.js';
import { openRequestDialog } from '../components/requestDialog.js';
import { liveTable } from './shared.js';

export function mount(root, { query }) {
  let users = [];
  let registry = [];
  let commands = [];
  let byPerm = new Map();
  let usersById = new Map();

  const permName = (id) => byPerm.get(id)?.name || `${id} (removed)`;

  const expireBtn = button('Expire overdue', { variant: 'secondary', iconName: 'clock' });
  expireBtn.addEventListener('click', () => withBusy(expireBtn, async () => {
    const overdue = overdueCommands(commands, serverNow());
    if (!overdue.length) { toast('No overdue requests.'); return; }
    const n = await expireCommands(overdue);
    toastSuccess(`Marked ${n} request${n === 1 ? '' : 's'} as expired.`);
  }));

  const table = createTable({
    caption: 'Permission requests',
    searchPlaceholder: 'Search user, permission, admin…',
    initialSort: { key: 'createdAt', dir: 'desc' },
    rowKey: (c) => `${c.uid}/${c.id}`,
    pageSize: 25,
    empty: { icon: 'send', title: 'No requests yet', message: 'Requests you send to devices appear here with their live status.' },
    filters: [
      { key: 'status', label: 'Status', allLabel: 'All statuses', initial: query.status || '',
        options: [{ value: 'active', label: 'Active (pending or delivered)' }, ...Object.values(COMMAND_STATUS).map((s) => ({ value: s, label: humanize(s) }))],
        test: (c, v) => (v === 'active' ? isCommandActive(c, serverNow()) : effectiveCommandStatus(c, serverNow()) === v) },
      { key: 'type', label: 'Type', allLabel: 'All types', options: Object.entries(COMMAND_TYPE_LABELS).map(([value, label]) => ({ value, label })), test: (c, v) => c.type === v },
      { key: 'permission', label: 'Permission', allLabel: 'All permissions',
        options: (rows) => [...new Set(rows.map((c) => c.permissionId))].map((id) => ({ value: id, label: permName(id) })).sort((a, b) => a.label.localeCompare(b.label)),
        test: (c, v) => c.permissionId === v },
    ],
    columns: [
      { key: 'user', label: 'User', render: (c) => userRef(c.uid, usersById), sortValue: (c) => displayName(usersById.get(c.uid) || { uid: c.uid }).toLowerCase(), searchValue: (c) => `${displayName(usersById.get(c.uid) || { uid: c.uid })} ${c.uid}` },
      { key: 'type', label: 'Type', render: (c) => COMMAND_TYPE_LABELS[c.type] || humanize(c.type) },
      { key: 'permission', label: 'Permission', render: (c) => permName(c.permissionId), sortValue: (c) => permName(c.permissionId) },
      { key: 'status', label: 'Status', render: (c) => statusBadge('command', effectiveCommandStatus(c, serverNow())), sortValue: (c) => effectiveCommandStatus(c, serverNow()) },
      { key: 'message', label: 'Message', render: (c) => (c.message ? h('span', { class: 'truncate', style: { display: 'inline-block', maxWidth: '240px' }, title: c.message }, c.message) : '') },
      { key: 'requestedBy', label: 'Requested by', render: (c) => c.requestedByEmail || c.requestedBy, sortValue: (c) => c.requestedByEmail },
      { key: 'createdAt', label: 'Created', render: (c) => h('span', { title: formatDateTime(c.createdAt) }, relativeTime(c.createdAt, serverNow())), sortValue: (c) => c.createdAt, searchValue: () => '' },
      { key: 'expiresAt', label: 'Expires', render: (c) => h('span', { title: formatDateTime(c.expiresAt) }, relativeTime(c.expiresAt, serverNow())), sortValue: (c) => c.expiresAt, searchValue: () => '' },
      { key: 'updatedAt', label: 'Last update', render: (c) => formatDateTime(c.respondedAt || c.deliveredAt || c.cancelledAt || c.updatedAt), sortValue: (c) => c.updatedAt, searchValue: () => '' },
      { key: 'actions', label: '', sortable: false, className: 'cell-actions', searchValue: () => '',
        render: (c) => (isCommandActive(c, serverNow())
          ? iconButton('x', 'Cancel request', { danger: true, onClick: () => confirmCancel(c) })
          : '') },
    ],
  });

  function confirmCancel(c) {
    return confirmDialog({
      title: 'Cancel this request?',
      message: `“${COMMAND_TYPE_LABELS[c.type] || c.type}” for ${permName(c.permissionId)} will be cancelled for ${displayName(usersById.get(c.uid) || { uid: c.uid })}.`,
      confirmLabel: 'Cancel request',
      onConfirm: async () => { await cancelCommand(c, permName(c.permissionId)); toastSuccess('Request cancelled.'); },
    });
  }

  root.append(
    pageHeader({
      title: 'Permission Requests',
      subtitle: 'Requests delivered to devices and their lifecycle: Pending → Delivered → Approved / Denied / Expired / Cancelled.',
      actions: [expireBtn, button('New request', { variant: 'primary', iconName: 'send', onClick: () => openRequestDialog({ users, registry }) })],
    }),
    h('div', { class: 'stack' },
      notice('Approved means the user accepted the prompt. The actual permission status is always the one the device reports on the user’s Permissions tab.', { tone: 'info' }),
      table.el));

  return liveTable(table, { users: PATHS.users(), registry: PATHS.registry(), commands: PATHS.commands() }, (data) => {
    users = normalizeUsers(data.users);
    registry = normalizeRegistry(data.registry);
    commands = flattenCommands(data.commands);
    byPerm = registryById(registry);
    usersById = new Map(users.map((u) => [u.uid, u]));
    table.setRows(commands);
  });
}
