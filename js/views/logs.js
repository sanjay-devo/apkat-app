import { PATHS } from '../services/paths.js';
import { normalizeUsers, flattenLogs, displayName } from '../lib/model.js';
import { formatDateTime, humanize, toCsv, isTs } from '../lib/format.js';
import { h, downloadFile } from '../components/dom.js';
import { pageHeader, button } from '../components/controls.js';
import { createTable } from '../components/table.js';
import { userRef } from '../components/userCell.js';
import { liveTable } from './shared.js';

export function mount(root) {
  let usersById = new Map();
  const userLabel = (uid) => (uid ? displayName(usersById.get(uid) || { uid }) : 'System');

  const table = createTable({
    caption: 'Admin activity log',
    searchPlaceholder: 'Search action, admin, user, summary…',
    initialSort: { key: 'timestamp', dir: 'desc' },
    pageSize: 25,
    rowKey: (l) => `${l.scope}/${l.id}`,
    empty: { icon: 'list', title: 'No activity yet', message: 'Every admin action is written here together with the change it records.' },
    filters: [
      { key: 'action', label: 'Action', allLabel: 'All actions', options: (rows) => [...new Set([...rows.map((l) => l.action)])].filter((a) => a).sort().map((a) => ({ value: a, label: humanize(a) })), test: (l, v) => l.action === v },
      { key: 'scope', label: 'Scope', allLabel: 'Users and system', options: [{ value: 'user', label: 'User actions' }, { value: 'system', label: 'System actions' }], test: (l, v) => (v === 'system' ? !l.targetUid : !!l.targetUid) },
      { key: 'actor', label: 'Admin', allLabel: 'All admins', options: (rows) => [...new Set(rows.map((l) => l.actorEmail).filter(Boolean))].sort(), test: (l, v) => l.actorEmail === v },
    ],
    columns: [
      { key: 'timestamp', label: 'Time', render: (l) => h('span', { class: 'nowrap' }, formatDateTime(l.timestamp)), sortValue: (l) => l.timestamp, searchValue: () => '' },
      { key: 'action', label: 'Action', render: (l) => h('span', { class: 'badge' }, humanize(l.action)), sortValue: (l) => l.action },
      { key: 'summary', label: 'Summary', render: (l) => l.summary },
      { key: 'actorEmail', label: 'Admin', render: (l) => l.actorEmail || l.actorUid },
      { key: 'target', label: 'User', render: (l) => userRef(l.targetUid, usersById), sortValue: (l) => userLabel(l.targetUid), searchValue: (l) => `${userLabel(l.targetUid)} ${l.targetUid}` },
    ],
  });

  const exportBtn = button('Export CSV', { variant: 'secondary', iconName: 'download', onClick: () => {
    const rows = table.getFilteredRows();
    const csv = toCsv(rows, [
      { label: 'timestamp', value: (l) => (isTs(l.timestamp) ? new Date(l.timestamp).toISOString() : '') },
      { label: 'action', value: (l) => l.action },
      { label: 'summary', value: (l) => l.summary },
      { label: 'actorEmail', value: (l) => l.actorEmail },
      { label: 'actorUid', value: (l) => l.actorUid },
      { label: 'targetUid', value: (l) => l.targetUid },
    ]);
    downloadFile(`activity-logs-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv');
  } });

  root.append(
    pageHeader({ title: 'Activity Logs', subtitle: 'Append-only audit trail of admin actions. Each entry is written atomically with the change it records; older entries are removed by the retention policy in Admin Settings.', actions: [exportBtn] }),
    table.el);

  return liveTable(table, { logs: PATHS.activityLogs(), users: PATHS.users() }, (data) => {
    usersById = new Map(normalizeUsers(data.users).map((u) => [u.uid, u]));
    table.setRows(flattenLogs(data.logs));
  });
}
