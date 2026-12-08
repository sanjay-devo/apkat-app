import { PATHS } from '../services/paths.js';
import { serverNow } from '../services/connection.js';
import { normalizeUsers, displayName, presenceLabel } from '../lib/model.js';
import { formatDateTime, relativeTime, formatBytes, formatPercent, humanize, sdkLabel } from '../lib/format.js';
import { h, replace } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { pageHeader } from '../components/controls.js';
import { createTable } from '../components/table.js';
import { presenceBadge, badge } from '../components/badges.js';
import { userCell } from '../components/userCell.js';
import { liveTable } from './shared.js';

const STALE_MS = 24 * 3600 * 1000;

export function mount(root, { query }) {
  const summary = h('div', { class: 'stats' });

  const table = createTable({
    caption: 'Device health and connectivity',
    searchPlaceholder: 'Search user, model, device ID…',
    initialSort: { key: 'lastActive', dir: 'desc' },
    rowKey: (u) => u.uid,
    onRowClick: (u) => { window.location.hash = `#/users/${encodeURIComponent(u.uid)}/device`; },
    empty: { icon: 'smartphone', title: 'No devices registered', message: 'Devices appear here once the Android app registers and reports presence.' },
    filters: [
      { key: 'status', label: 'Status', allLabel: 'All devices', initial: query.status || '',
        options: [{ value: 'online', label: 'Online' }, { value: 'offline', label: 'Offline' }, { value: 'stale', label: 'Inactive > 24h' }],
        test: (u, v) => (v === 'online' ? u.online : v === 'offline' ? !u.online : !u.online && (!u.lastActive || serverNow() - u.lastActive > STALE_MS)) },
      { key: 'telemetry', label: 'Telemetry', allLabel: 'Any telemetry consent',
        options: [{ value: 'yes', label: 'Telemetry consented' }, { value: 'no', label: 'No telemetry consent' }],
        test: (u, v) => (v === 'yes' ? u.consent.telemetryGranted : !u.consent.telemetryGranted) },
    ],
    columns: [
      { key: 'user', label: 'User', render: (u) => userCell(u, [u.device.manufacturer, u.device.model].filter(Boolean).join(' ')), sortValue: (u) => displayName(u).toLowerCase(), searchValue: (u) => `${u.name} ${u.email} ${u.phone} ${u.uid} ${u.device.model} ${u.device.manufacturer} ${u.device.deviceId}` },
      { key: 'status', label: 'Status', render: presenceBadge, sortValue: presenceLabel },
      { key: 'lastActive', label: 'Last active', render: (u) => h('span', { title: formatDateTime(u.lastActive) }, relativeTime(u.lastActive, serverNow())), sortValue: (u) => u.lastActive, searchValue: () => '' },
      { key: 'android', label: 'Android', render: (u) => (u.device.androidVersion ? `Android ${u.device.androidVersion}` : sdkLabel(u.device.sdkInt)), sortValue: (u) => u.device.sdkInt },
      { key: 'app', label: 'App', render: (u) => u.device.appVersion, sortValue: (u) => u.device.appVersionCode ?? u.device.appVersion },
      { key: 'battery', label: 'Battery', searchValue: () => '', sortValue: (u) => (u.consent.telemetryGranted ? u.telemetry.battery?.level : null),
        render: (u) => consented(u, () => {
          const lvl = u.telemetry.battery?.level;
          if (typeof lvl !== 'number') return '';
          const tone = lvl <= 15 ? 'danger' : lvl <= 30 ? 'warning' : 'neutral';
          return badge(`${formatPercent(lvl)}${u.telemetry.battery?.charging ? ' · charging' : ''}`, tone, { dot: tone !== 'neutral' });
        }) },
      { key: 'storage', label: 'Free storage', searchValue: () => '', sortValue: (u) => (u.consent.telemetryGranted ? u.telemetry.storage?.freeBytes : null),
        render: (u) => consented(u, () => (typeof u.telemetry.storage?.freeBytes === 'number' ? `${formatBytes(u.telemetry.storage.freeBytes)} / ${formatBytes(u.telemetry.storage.totalBytes)}` : '')) },
      { key: 'network', label: 'Network', searchValue: () => '', sortValue: (u) => (u.consent.telemetryGranted ? u.telemetry.network?.type : null),
        render: (u) => consented(u, () => (u.telemetry.network?.type ? humanize(u.telemetry.network.type) : '')) },
      { key: 'reported', label: 'Telemetry report', searchValue: () => '', sortValue: (u) => (u.consent.telemetryGranted ? u.telemetry.updatedAt : null),
        render: (u) => consented(u, () => (u.telemetry.updatedAt ? relativeTime(u.telemetry.updatedAt, serverNow()) : '')) },
    ],
  });

  root.append(
    pageHeader({ title: 'Device Monitoring', subtitle: 'Live presence for every registered device. Health data is shown only where the user consented to telemetry.' }),
    h('div', { class: 'stack' }, summary, table.el));

  return liveTable(table, { users: PATHS.users() }, (data) => {
    const devices = normalizeUsers(data.users).filter((u) => u.hasDevice);
    const now = serverNow();
    const online = devices.filter((u) => u.online).length;
    const stale = devices.filter((u) => !u.online && (!u.lastActive || now - u.lastActive > STALE_MS)).length;
    const consentedCount = devices.filter((u) => u.consent.telemetryGranted).length;
    const lowBattery = devices.filter((u) => u.consent.telemetryGranted && typeof u.telemetry.battery?.level === 'number' && u.telemetry.battery.level <= 15).length;
    const tile = (label, value, iconNode) => h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, iconNode, label), h('span', { class: 'stat-value' }, value.toLocaleString()));
    replace(summary,
      tile('Online', online, h('span', { class: 'status-dot is-online' })),
      tile('Offline', devices.length - online, h('span', { class: 'status-dot' })),
      tile('Inactive > 24h', stale, icon('clock', { size: 16 })),
      tile('Telemetry consented', consentedCount, icon('lock', { size: 16 })),
      tile('Low battery (≤ 15%)', lowBattery, icon('battery', { size: 16 })));
    table.setRows(devices);
  });
}

function consented(u, fn) {
  if (!u.consent.telemetryGranted) return h('span', { class: 'caption' }, 'No consent');
  return fn();
}
