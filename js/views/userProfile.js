import { PATHS, COMMAND_TYPE, COMMAND_TYPE_LABELS } from '../services/paths.js';
import { listenAll } from '../services/listeners.js';
import { serverNow } from '../services/connection.js';
import { setFeatureEnabled } from '../services/users.js';
import { cancelCommand } from '../services/commands.js';
import {
  normalizeUser, normalizeRegistry, activeRegistry, permissionState, isSupportedOnDevice, userCommandsList,
  activeCommandsByPermission, effectiveCommandStatus, flattenLogs, userHistoryList, displayName, registryById,
  authMethod, AUTH_METHOD_LABELS,
} from '../lib/model.js';
import { formatDateTime, relativeTime, formatBytes, formatPercent, sdkLabel, humanize } from '../lib/format.js';
import { h, replace, copyText } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { pageHeader, button, tabs as tabsControl, iconButton } from '../components/controls.js';
import { presenceBadge, statusBadge, badge } from '../components/badges.js';
import { avatar } from '../components/userCell.js';
import { permissionCard } from '../components/permissionCard.js';
import { emptyState, errorState, notice, skeletonPage } from '../components/feedback.js';
import { confirmDialog } from '../components/modal.js';
import { toast, toastSuccess } from '../components/toast.js';
import { openRequestDialog } from '../components/requestDialog.js';
import { confirmDeleteUser } from './users.js';

const TABS = [
  { id: 'profile', label: 'Profile' },
  { id: 'device', label: 'Device' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'shared-data', label: 'Shared Data' },
  { id: 'telemetry', label: 'Telemetry' },
  { id: 'history', label: 'History' },
];

export function mount(root, { params }) {
  const uid = params.uid;
  let tab = TABS.some((t) => t.id === params.tab) ? params.tab : 'profile';
  let data = null;
  let unsub = null;

  const start = () => {
    unsub?.();
    replace(root, skeletonPage());
    unsub = listenAll({
      user: PATHS.user(uid),
      registry: PATHS.registry(),
      commands: PATHS.userCommands(uid),
      logs: PATHS.userLogs(uid),
    }, (raw) => {
      if (!raw.user) { data = null; renderMissing(); return; }
      data = {
        user: normalizeUser(uid, raw.user),
        registry: normalizeRegistry(raw.registry),
        commands: userCommandsList(uid, raw.commands),
        logs: flattenLogs({ [uid]: raw.logs }),
      };
      renderPage();
    }, (err) => { unsub?.(); replace(root, errorState({ error: err, onRetry: start })); });
  };

  // Persistent page chrome, built on first data and updated in place.
  let header = null;
  let tabBar = null;
  let body = null;

  function renderMissing() {
    header = null;
    replace(root,
      pageHeader({ title: 'User not found', back: { href: '#/users', label: 'Users & Devices' } }),
      h('div', { class: 'card' }, emptyState({ icon: 'user', title: 'This user does not exist', message: 'The record may have been deleted, or the link is wrong.', action: { label: 'Back to users', variant: 'secondary', onClick: () => { window.location.hash = '#/users'; } } })));
  }

  function renderPage() {
    const { user } = data;
    const newHeader = h('div', { class: 'page-header' },
      h('div', { class: 'row', style: { gap: '16px', flexWrap: 'nowrap', minWidth: '0' } },
        avatar(user, { large: true }),
        h('div', { class: 'page-header-text' },
          h('a', { class: 'breadcrumb', href: '#/users' }, icon('arrow-left', { size: 14 }), 'Users & Devices'),
          h('h1', { class: 'truncate' }, displayName(user)),
          h('div', { class: 'row' }, presenceBadge(user), h('span', { class: 'kbd-id' }, user.uid),
            iconButton('copy', 'Copy user ID', { onClick: async () => { if (await copyText(user.uid)) toast('User ID copied.'); } })))),
      h('div', { class: 'page-header-actions' },
        button('New request', { variant: 'primary', iconName: 'send', disabled: !user.hasDevice, onClick: () => openRequestDialog({ users: [user], registry: data.registry, uid }) }),
        button('Delete data', { variant: 'danger-outline', iconName: 'trash', onClick: () => confirmDeleteUser(user, { onDone: () => { window.location.hash = '#/users'; } }) })));

    if (!header) {
      tabBar = tabsControl({
        items: TABS,
        active: tab,
        label: 'User sections',
        onChange: (id) => {
          tab = id;
          history.replaceState(null, '', `#/users/${encodeURIComponent(uid)}/${id}`);
          renderTab();
        },
      });
      body = h('div', { class: 'stack', role: 'tabpanel' });
      header = newHeader;
      replace(root, header, h('div', { class: 'stack' }, tabBar.el, body));
    } else {
      header.replaceWith(newHeader);
      header = newHeader;
    }
    renderTab();
  }

  function renderTab() {
    if (!data) return;
    body.setAttribute('aria-labelledby', `tab-${tab}`);
    const renderers = { profile: renderProfile, device: renderDevice, permissions: renderPermissions, 'shared-data': renderSharedData, telemetry: renderTelemetry, history: renderHistory };
    replace(body, renderers[tab](data));
  }

  start();
  return () => unsub?.();
}

/* ------------------------------------------------------------------ tabs */

const dl = (pairs) => h('dl', { class: 'dl' }, pairs.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v == null || v === '' ? '—' : v)]));
const card = (title, content, extra = null) => h('section', { class: 'card' },
  h('div', { class: 'card-header' }, h('h2', null, title), extra), h('div', { class: 'card-body' }, content));

function renderProfile({ user }) {
  const c = user.consent;
  return h('div', { class: 'grid grid-2' },
    card('Profile', dl([
      ['Name', user.name],
      ['User ID', h('span', { class: 'kbd-id' }, user.uid)],
      ['Email', user.email],
      ['Sign-in', AUTH_METHOD_LABELS[authMethod(user)]],
      ['Phone', user.phone],
      ['Registered', formatDateTime(user.createdAt)],
      ['Profile updated', formatDateTime(user.updatedAt)],
    ])),
    card('Consent', dl([
      ['Telemetry consent', c.telemetryGranted ? badge('Given', 'success') : badge('Not given', 'neutral')],
      ['Telemetry consent updated', formatDateTime(c.telemetryUpdatedAt)],
      ['Terms accepted', formatDateTime(c.termsAcceptedAt)],
      ['Privacy policy version', c.privacyPolicyVersion],
    ])));
}

function renderDevice({ user }) {
  const d = user.device;
  if (!user.hasDevice) return h('div', { class: 'card' }, emptyState({ icon: 'smartphone', title: 'No device registered', message: 'This user has not registered a device from the Android app yet.' }));
  return h('div', { class: 'grid grid-2' },
    card('Device', dl([
      ['Device ID', h('span', { class: 'kbd-id' }, d.deviceId)],
      ['Manufacturer', d.manufacturer],
      ['Model', d.model],
      ['Android version', [d.androidVersion && `Android ${d.androidVersion}`, d.sdkInt != null && `API ${d.sdkInt}`].filter(Boolean).join(' · ') || sdkLabel(d.sdkInt)],
      ['App version', [d.appVersion, d.appVersionCode != null && `(build ${d.appVersionCode})`].filter(Boolean).join(' ')],
      ['Registered on device', formatDateTime(d.registeredAt)],
      ['Device record updated', formatDateTime(d.updatedAt)],
    ])),
    card('Connectivity', dl([
      ['Status', presenceBadge(user)],
      ['Last active', h('span', { title: formatDateTime(user.lastActive) }, `${relativeTime(user.lastActive, serverNow())}${user.lastActive ? ` · ${formatDateTime(user.lastActive)}` : ''}`)],
      ['Push (FCM) token', d.hasFcmToken ? badge('Registered', 'success') : badge('Not registered', 'neutral')],
      ['FCM token updated', formatDateTime(d.fcmTokenUpdatedAt)],
    ])));
}

function renderPermissions({ user, registry, commands }) {
  const entries = activeRegistry(registry);
  if (!entries.length) {
    return h('div', { class: 'card' }, emptyState({ icon: 'shield', title: 'No active permissions in the registry', message: 'Add or enable permissions in Permission Management. They will appear here automatically.', action: { label: 'Open Permission Management', onClick: () => { window.location.hash = '#/permissions'; } } }));
  }
  const now = serverNow();
  const pendingByPerm = activeCommandsByPermission(commands, now);
  const counts = { GRANTED: 0, DENIED: 0, NOT_REQUESTED: 0, UNAVAILABLE: 0 };
  const cards = entries.map((entry) => {
    const state = permissionState(user, entry.permissionId);
    counts[state.deviceStatus]++;
    return permissionCard({
      entry,
      state,
      pending: pendingByPerm.get(entry.permissionId) || null,
      supported: isSupportedOnDevice(entry, user),
      onToggleFeature: async (on) => {
        await setFeatureEnabled(user.uid, entry, on);
        toastSuccess(`App feature for ${entry.name} ${on ? 'enabled' : 'disabled'}.`);
      },
      onRequest: () => openRequestDialog({ users: [user], registry, uid: user.uid, permissionId: entry.permissionId, type: COMMAND_TYPE.REQUEST_PERMISSION }),
      onExplain: () => openRequestDialog({ users: [user], registry, uid: user.uid, permissionId: entry.permissionId, type: COMMAND_TYPE.SHOW_EXPLANATION }),
      onCancel: (cmd) => confirmCancel(cmd, entry.name),
    });
  });
  return h('div', { class: 'stack' },
    notice('Status and consent are reported by the user’s device. The “App feature” switch only turns your app’s own feature on or off; Android permissions can only be granted or revoked by the user on their phone.', { tone: 'info' }),
    h('div', { class: 'chip-row' },
      statusBadge('device', 'GRANTED'), h('span', { class: 'small' }, counts.GRANTED),
      statusBadge('device', 'DENIED'), h('span', { class: 'small' }, counts.DENIED),
      statusBadge('device', 'NOT_REQUESTED'), h('span', { class: 'small' }, counts.NOT_REQUESTED),
      statusBadge('device', 'UNAVAILABLE'), h('span', { class: 'small' }, counts.UNAVAILABLE)),
    user.hasDevice ? null : notice('This user has no registered device, so requests cannot be delivered yet.', { tone: 'warning', iconName: 'alert' }),
    h('div', { class: 'grid grid-cards' }, cards));
}

function confirmCancel(cmd, name) {
  return confirmDialog({
    title: 'Cancel this request?',
    message: `The pending “${COMMAND_TYPE_LABELS[cmd.type] || cmd.type}” request for ${name} will be cancelled. If the phone already showed it, the app will dismiss it.`,
    confirmLabel: 'Cancel request',
    onConfirm: async () => { await cancelCommand(cmd, name); toastSuccess('Request cancelled.'); },
  });
}

function renderSharedData({ user, registry }) {
  // Show every active permission, not only permissions that define an optional data module.
  // Permission status/consent is already reported by the Android app under users/{uid}/permissions.
  const entries = activeRegistry(registry);
  if (!entries.length) return h('div', { class: 'card' }, emptyState({ icon: 'shield', title: 'No active permissions', message: 'Enable permissions in Permission Management to see their device-reported status here.' }));
  const shared = user.sharedData || {};
  const settings = user.dataSharingSettings || {};
  const cards = entries.map((entry) => {
    const state = permissionState(user, entry.permissionId);
    const moduleId = entry.dataModuleId || '';
    const consent = moduleId ? (settings[moduleId] || {}) : {};
    const payload = moduleId ? (shared[moduleId] || {}) : {};
    const records = Object.values(payload.records || {}).filter((record) => record && typeof record === 'object');
    const updatedAt = payload.updatedAt || payload.syncedAt || null;
    const schemaFields = Array.isArray(entry.dataSchema?.fields) ? entry.dataSchema.fields : [];
    const fields = schemaFields.length ? schemaFields : records[0]
      ? Object.keys(records[0]).filter((key) => !['id', 'label', 'name', 'updatedAt'].includes(key)).map((key) => ({ key, label: humanize(key) }))
      : [];
    const formatValue = (value) => {
      if (value == null || value === '') return '—';
      if (typeof value === 'boolean') return value ? 'Yes' : 'No';
      if (Array.isArray(value)) return value.map(String).join(', ');
      if (typeof value === 'object') return Object.entries(value).map(([key, item]) => `${humanize(key)}: ${String(item)}`).join(' · ');
      return String(value);
    };
    const recordNodes = records.slice(0, 100).map((record, index) => h('div', { class: 'shared-record' },
      h('strong', { class: 'small' }, record.label || record.name || `Record ${index + 1}`),
      h('dl', { class: 'perm-rows' }, fields.filter((field) => Object.prototype.hasOwnProperty.call(record, field.key))
        .flatMap((field) => [h('dt', null, field.label || humanize(field.key)), h('dd', null, formatValue(record[field.key]))])),
      record.updatedAt ? h('span', { class: 'caption' }, `Updated ${formatDateTime(record.updatedAt)}`) : null));
    const content = records.length
      ? h('div', { class: 'stack' }, recordNodes, records.length > 100 ? h('p', { class: 'caption' }, `Showing 100 of ${records.length} records.`) : null)
      : emptyState({
        icon: moduleId ? 'database' : 'shield-check',
        title: moduleId ? 'No shared records' : 'Permission status only',
        message: moduleId
          ? (consent.enabled === true ? 'Waiting for the device to sync this user-approved module.' : 'No user-approved records are currently shared for this module.')
          : 'The device reports access status and consent for this permission. No private content is collected.',
      });
    const details = [
      ['Permission ID', h('span', { class: 'kbd-id' }, entry.permissionId)],
      ['Android permission', entry.androidPermission || 'Not specified'],
      ['Permission type', humanize(entry.permissionType)],
      ['Device status updated', state.updatedAt ? `${relativeTime(state.updatedAt, serverNow())} · ${formatDateTime(state.updatedAt)}` : 'Not reported yet'],
      ['In-app consent', humanize(state.consent)],
      ['Status reporting', state.reported ? 'Received from device' : 'Awaiting device report'],
    ];
    if (moduleId) details.push(
      ['Data module', h('span', { class: 'kbd-id' }, moduleId)],
      ['Sharing', consent.enabled === true ? badge('Enabled', 'success') : badge('Off', 'neutral')],
      ['Consent updated', formatDateTime(consent.updatedAt)],
      ['Last data sync', updatedAt ? `${relativeTime(updatedAt, serverNow())} · ${formatDateTime(updatedAt)}` : 'Not synced'],
      ['Records shared', records.length],
      ['Collection mode', entry.collectionMode || 'User-approved'],
      ['Retention policy', entry.retentionPolicy || 'Not configured'],
    );
    return card(entry.name, h('div', { class: 'stack' },
      h('div', { class: 'chip-row' },
        statusBadge('device', state.deviceStatus),
        badge(humanize(state.consent), state.consent === 'GIVEN' ? 'success' : 'neutral'),
        moduleId ? (consent.enabled === true ? badge('Sharing enabled', 'success') : badge('Sharing off', 'neutral')) : badge('Status only', 'neutral')),
      entry.description ? h('p', { class: 'muted' }, entry.description) : null,
      dl(details),
      content,
      h('p', { class: 'caption' }, 'Android permission access does not itself authorize data collection. Only separately user-approved, supported data modules may upload records.')
    ));
  });
  const loc = user.locationSharing || {};
  const locationConsentGiven = loc.consentStatus === 'GIVEN';
  const locationExpiry = typeof loc.expiresAt === 'number' ? loc.expiresAt : 0;
  const locationExpired = locationConsentGiven && (!locationExpiry || locationExpiry <= serverNow());
  const locationActive = loc.enabled === true && locationConsentGiven && !locationExpired;
  const hasCoords = locationActive && typeof loc.latitude === 'number' && typeof loc.longitude === 'number';
  const locationCard = card('Live location', h('div', { class: 'stack' },
    h('div', { class: 'chip-row' }, badge(locationActive ? 'Sharing active' : 'Sharing stopped', locationActive ? 'success' : 'neutral'),
      badge(locationExpired ? 'Consent expired' : locationConsentGiven ? 'Consent given' : loc.consentStatus === 'WITHDRAWN' ? 'Consent withdrawn' : 'Location opt-in needed', 'neutral')),
    dl([
      ['Latitude', hasCoords ? loc.latitude.toFixed(6) : '—'],
      ['Longitude', hasCoords ? loc.longitude.toFixed(6) : '—'],
      ['Accuracy', typeof loc.accuracyMeters === 'number' ? `${Math.round(loc.accuracyMeters)} m` : '—'],
      ['Last update', loc.updatedAt ? formatDateTime(loc.updatedAt) : 'No location received'],
      ['Consent time', loc.consentAt ? formatDateTime(loc.consentAt) : '—'],
      ['Consent expires', locationExpiry ? formatDateTime(locationExpiry) : '—'],
    ]),
    hasCoords ? h('a', { class: 'btn btn-secondary', href: `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`, target: '_blank', rel: 'noopener noreferrer' }, 'Open in Google Maps') : null,
    h('p', { class: 'caption' }, 'Android Fine Location access and live-location sharing are separate. The device user must explicitly agree in the app’s Data Sharing screen. Consent expires after 72 hours; expired consent is not treated as active and coordinates are hidden. Updates target approximately 5 seconds while the foreground location service is active.')
  ));
  return h('div', { class: 'stack' },
    locationCard,
    notice('Every active permission is listed here, including permissions that share status only. Device status and in-app consent are stored separately. Private content such as message contents, call logs, recordings, full contact lists and other apps’ notification contents is not automatically uploaded.', { tone: 'info' }),
    h('div', { class: 'grid grid-cards' }, cards));
}

function renderTelemetry({ user }) {
  if (!user.consent.telemetryGranted) {
    return h('div', { class: 'card' }, emptyState({ icon: 'lock', title: 'No telemetry consent', message: 'Device health is shown only when the user has explicitly consented in the Android app. Nothing is collected without consent.' }));
  }
  const t = user.telemetry;
  const battery = t.battery || {};
  const storage = t.storage || {};
  const network = t.network || {};
  const used = typeof storage.totalBytes === 'number' && typeof storage.freeBytes === 'number' ? storage.totalBytes - storage.freeBytes : null;
  const usedPct = used != null && storage.totalBytes > 0 ? (used / storage.totalBytes) * 100 : null;
  const hasAny = t.battery || t.storage || t.network;
  if (!hasAny) return h('div', { class: 'card' }, emptyState({ icon: 'activity', title: 'Waiting for the first report', message: 'Consent is given. Telemetry will appear after the app sends its first report.' }));
  const meter = (pct, tone) => h('div', { class: 'bar' }, h('span', { class: tone, style: { width: `${Math.max(0, Math.min(100, pct || 0))}%` } }));
  return h('div', { class: 'stack' },
    h('p', { class: 'caption' }, `Last report ${relativeTime(t.updatedAt, serverNow())} · ${formatDateTime(t.updatedAt)}. Only battery, storage and network type are collected.`),
    h('div', { class: 'grid grid-cards' },
      card('Battery', h('div', { class: 'meter' },
        h('span', { class: 'stat-value' }, formatPercent(battery.level)),
        meter(battery.level, battery.level != null && battery.level <= 15 ? 'seg-danger' : battery.level != null && battery.level <= 30 ? 'seg-warning' : 'seg-success'),
        h('span', { class: 'caption' }, battery.charging === true ? 'Charging' : battery.charging === false ? 'On battery' : 'Charging state unknown')), icon('battery')),
      card('Storage', h('div', { class: 'meter' },
        h('span', { class: 'stat-value' }, formatBytes(storage.freeBytes)),
        meter(usedPct, usedPct != null && usedPct >= 90 ? 'seg-danger' : usedPct != null && usedPct >= 75 ? 'seg-warning' : 'seg-neutral'),
        h('span', { class: 'caption' }, `free of ${formatBytes(storage.totalBytes)}${usedPct != null ? ` · ${Math.round(usedPct)}% used` : ''}`)), icon('hard-drive')),
      card('Network', h('div', { class: 'meter' },
        h('span', { class: 'stat-value' }, humanize(network.type)),
        h('span', { class: 'caption' }, network.connected === true ? 'Connected' : network.connected === false ? 'Not connected' : 'Connection unknown')), icon('wifi'))));
}

function renderHistory({ user, registry, commands, logs }) {
  const byId = registryById(registry);
  const now = serverNow();
  const permName = (id) => byId.get(id)?.name || id || '';
  const items = [
    ...userHistoryList(user).map((x) => ({
      at: x.at, kind: 'device',
      title: x.type === 'PERMISSION_CHANGE' ? `${permName(x.permissionId)}: ${humanize(x.from) || '—'} → ${humanize(x.to)}`
        : x.type === 'CONSENT_CHANGE' ? `Consent for ${permName(x.permissionId)}: ${humanize(x.from) || '—'} → ${humanize(x.to)}`
          : x.type === 'TELEMETRY_CONSENT_CHANGE' ? `Telemetry consent: ${humanize(x.from) || '—'} → ${humanize(x.to)}`
            : humanize(x.type),
      meta: 'Reported by device',
    })),
    ...commands.map((c) => ({
      at: c.createdAt, kind: 'request',
      title: `${COMMAND_TYPE_LABELS[c.type] || humanize(c.type)}: ${permName(c.permissionId)}`,
      meta: `Request by ${c.requestedByEmail || 'admin'}`,
      status: effectiveCommandStatus(c, now),
    })),
    ...logs.filter((l) => l.action !== 'COMMAND_CREATED').map((l) => ({ at: l.timestamp, kind: 'admin', title: l.summary || humanize(l.action), meta: `Admin · ${l.actorEmail}` })),
  ].sort((a, b) => (b.at || 0) - (a.at || 0));

  if (!items.length) return h('div', { class: 'card' }, emptyState({ icon: 'clock', title: 'No history yet', message: 'Permission changes, consent changes, requests and admin actions for this user will appear here.' }));

  return h('section', { class: 'card' }, h('div', { class: 'card-body' },
    h('ul', { class: 'timeline' }, items.slice(0, 300).map((it) => h('li', { class: 'timeline-item' },
      h('span', { class: it.kind === 'device' ? 'status-dot is-online' : 'status-dot' }),
      h('div', { class: 'stack-sm', style: { gap: '2px' } },
        h('span', { class: 'small' }, it.title),
        h('span', { class: 'caption' }, it.meta),
        it.status ? h('span', null, statusBadge('command', it.status)) : null),
      h('span', { class: 'caption nowrap', title: formatDateTime(it.at) }, relativeTime(it.at, now)))))));
}

