import { PATHS } from '../services/paths.js';
import { listenAll } from '../services/listeners.js';
import { serverNow } from '../services/connection.js';
import { setFeatureEnabled } from '../services/users.js';
import {
  normalizeUser, normalizeRegistry, activeRegistry, permissionState, isSupportedOnDevice,
  flattenLogs, userHistoryList, displayName, registryById,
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
      logs: PATHS.userLogs(uid),
    }, (raw) => {
      if (!raw.user) { data = null; renderMissing(); return; }
      data = {
        user: normalizeUser(uid, raw.user),
        registry: normalizeRegistry(raw.registry),
        logs: flattenLogs({ [uid]: raw.logs }),
      };
      renderPage();
    }, (err) => { unsub?.(); replace(root, errorState({ error: err, onRetry: start })); });
  };

  // Persistent page chrome, built on first data and updated in place.
  let header = null;
  let tabBar = null;
  let body = null;
  let contactPage = 0;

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
    const viewData = tab === 'shared-data' ? {
      ...data,
      contactPage,
      onContactPageChange: (nextPage) => { contactPage = nextPage; renderTab(); },
    } : data;
    replace(body, renderers[tab](viewData));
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

function renderPermissions({ user, registry }) {
  const entries = activeRegistry(registry);
  if (!entries.length) {
    return h('div', { class: 'card' }, emptyState({ icon: 'shield', title: 'No active permissions in the registry', message: 'Add or enable permissions in Permission Management. They will appear here automatically.', action: { label: 'Open Permission Management', onClick: () => { window.location.hash = '#/permissions'; } } }));
  }
  const counts = { GRANTED: 0, DENIED: 0, NOT_REQUESTED: 0, UNAVAILABLE: 0 };
  const cards = entries.map((entry) => {
    const state = permissionState(user, entry.permissionId);
    counts[state.deviceStatus]++;
    return permissionCard({
      entry,
      state,
      supported: isSupportedOnDevice(entry, user),
      onToggleFeature: async (on) => {
        await setFeatureEnabled(user.uid, entry, on);
        toastSuccess(`App feature for ${entry.name} ${on ? 'enabled' : 'disabled'}.`);
      },
    });
  });
  return h('div', { class: 'stack' },
    notice('Status and consent are reported by the user’s device. The “App feature” switch only turns your app’s own feature on or off; Android permissions can only be granted or revoked by the user on their phone.', { tone: 'info' }),
    h('div', { class: 'chip-row' },
      statusBadge('device', 'GRANTED'), h('span', { class: 'small' }, counts.GRANTED),
      statusBadge('device', 'DENIED'), h('span', { class: 'small' }, counts.DENIED),
      statusBadge('device', 'NOT_REQUESTED'), h('span', { class: 'small' }, counts.NOT_REQUESTED),
      statusBadge('device', 'UNAVAILABLE'), h('span', { class: 'small' }, counts.UNAVAILABLE)),
    h('div', { class: 'grid grid-cards' }, cards));
}

function renderSharedData({ user, registry, contactPage = 0, onContactPageChange = () => {} }) {
  // Show every active permission, not only permissions that define an optional data module.
  // Permission status/consent is already reported by the Android app under users/{uid}/permissions.
  const entries = activeRegistry(registry);
  const hasActivePermissions = entries.length > 0;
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
  const usage = user.appUsage || {};
  const usageToday = usage.today || {};
  const usageApps = Object.values(usageToday.apps || {})
    .filter((app) => app && typeof app === 'object')
    .sort((a, b) => (b.foregroundMs || 0) - (a.foregroundMs || 0));
  const usageGiven = usage.consentStatus === 'GIVEN';
  const usageActive = usage.enabled === true && usageGiven;
  const durationLabel = (ms) => {
    if (typeof ms !== 'number' || ms < 0) return '—';
    const minutes = Math.floor(ms / 60000);
    const hours = Math.floor(minutes / 60);
    const remain = minutes % 60;
    return hours ? `${hours}h ${remain}m` : `${remain}m`;
  };
  const usageRows = usageApps.slice(0, 100).map((app) => h('div', { class: 'shared-record' },
    h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' } },
      h('div', { class: 'stack-sm', style: { gap: '2px', minWidth: '0' } },
        h('strong', { class: 'small' }, app.appName || app.packageName || 'Unknown app'),
        h('span', { class: 'caption' }, app.packageName || '')),
      h('strong', { class: 'small nowrap' }, durationLabel(app.foregroundMs))),
    h('span', { class: 'caption' }, `Last used: ${app.lastUsedAt ? formatDateTime(app.lastUsedAt) : '—'}`)));
  const appUsageCard = card('App usage', h('div', { class: 'stack' },
    h('div', { class: 'chip-row' },
      badge(usageActive ? 'Sharing active' : 'Sharing stopped', usageActive ? 'success' : 'neutral'),
      badge(usage.consentStatus === 'WITHDRAWN' ? 'Consent withdrawn' : usageGiven ? (usage.usageAccessGranted === false ? 'Usage access off' : 'Consent given') : 'Opt-in needed', 'neutral')),
    dl([
      ['Today', usageToday.date || 'No usage snapshot'],
      ['Total foreground time', durationLabel(usageToday.totalForegroundMs)],
      ['Apps used', typeof usageToday.appCount === 'number' ? usageToday.appCount : usageApps.length],
      ['Usage access', usage.usageAccessGranted === true ? 'Allowed' : usage.usageAccessGranted === false ? 'Not allowed' : 'Not reported'],
      ['Last sync', usage.updatedAt ? `${relativeTime(usage.updatedAt, serverNow())} · ${formatDateTime(usage.updatedAt)}` : 'No usage data received'],
      ['Consent time', usage.consentAt ? formatDateTime(usage.consentAt) : '—'],
    ]),
    usageRows.length
      ? h('div', { class: 'stack' }, h('h3', { class: 'small' }, 'Apps used today'), ...usageRows)
      : emptyState({ icon: 'bar-chart', title: 'No app usage received', message: usageActive ? 'Waiting for the first usage snapshot. Check that Usage access is enabled for Apkat on the device.' : 'The user has not enabled app-usage sharing, or has withdrawn consent.' }),
    h('p', { class: 'caption' }, 'Shows app names, package names, foreground time and last-used time from today’s device usage snapshot. The device user must enable Usage access and explicitly tap Send. Updates are scheduled about every 15 minutes and when the app returns to the foreground. Withdrawing consent stops updates and clears the uploaded usage snapshots.')
  ));
  const contacts = user.contacts || {};
  const contactList = Object.values(contacts.list || {})
    .filter((contact) => contact && typeof contact === 'object')
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  const contactsGiven = contacts.consentStatus === 'GIVEN';
  const contactsActive = contacts.enabled === true && contactsGiven;
  const CONTACTS_PER_PAGE = 100;
  const contactPageCount = Math.max(1, Math.ceil(contactList.length / CONTACTS_PER_PAGE));
  const safeContactPage = Math.min(Math.max(0, contactPage), contactPageCount - 1);
  const pageStart = safeContactPage * CONTACTS_PER_PAGE;
  const pageContacts = contactList.slice(pageStart, pageStart + CONTACTS_PER_PAGE);
  const contactRows = pageContacts.map((contact, index) => {
    const phones = Array.isArray(contact.phones) ? contact.phones.filter(Boolean) : [];
    const emails = Array.isArray(contact.emails) ? contact.emails.filter(Boolean) : [];
    return h('div', { class: 'shared-record' },
      h('strong', { class: 'small' }, contact.name || `Unnamed contact ${index + 1}`),
      phones.length ? h('div', { class: 'stack-sm' },
        h('span', { class: 'caption' }, 'Phone'),
        ...phones.map((phone) => h('span', { class: 'small' }, phone))) : null,
      emails.length ? h('div', { class: 'stack-sm' },
        h('span', { class: 'caption' }, 'Email'),
        ...emails.map((email) => h('span', { class: 'small' }, email))) : null,
      !phones.length && !emails.length ? h('span', { class: 'caption' }, 'No phone number or email') : null);
  });
  const contactsCard = card('Contacts', h('div', { class: 'stack' },
    h('div', { class: 'chip-row' },
      badge(contactsActive ? 'Sharing active' : 'Sharing stopped', contactsActive ? 'success' : 'neutral'),
      badge(contacts.consentStatus === 'WITHDRAWN' ? 'Consent withdrawn' : contactsGiven ? 'Consent given' : 'Opt-in needed', 'neutral')),
    dl([
      ['Contacts shared', typeof contacts.count === 'number' ? contacts.count : contactList.length],
      ['Contacts permission', contacts.contactsGranted === true ? 'Allowed' : contacts.contactsGranted === false ? 'Not allowed' : 'Not reported'],
      ['Purpose', contacts.purpose === 'automation' ? 'Organisation automation' : contacts.purpose || '—'],
      ['Last sync', contacts.updatedAt ? `${relativeTime(contacts.updatedAt, serverNow())} · ${formatDateTime(contacts.updatedAt)}` : 'No contacts received'],
      ['Consent time', contacts.consentAt ? formatDateTime(contacts.consentAt) : '—'],
      ['Consent version', contacts.consentVersion || '—'],
    ]),
    h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' } },
      h('h3', { class: 'small' }, 'Shared contacts'),
      contactList.length ? button('Export for Excel (.csv)', { variant: 'secondary', iconName: 'download', onClick: () => exportContactsExcel(contactList, user.name || user.uid) }) : null),
    contactRows.length
      ? h('div', { class: 'stack' }, ...contactRows,
        h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' } },
          h('span', { class: 'caption' }, `Showing ${pageStart + 1}–${pageStart + contactRows.length} of ${contactList.length} contacts · Page ${safeContactPage + 1} of ${contactPageCount}`),
          h('div', { class: 'row', style: { gap: '8px' } },
            button('Previous', { variant: 'secondary', disabled: safeContactPage === 0, onClick: () => onContactPageChange(safeContactPage - 1) }),
            button('Next', { variant: 'secondary', disabled: safeContactPage >= contactPageCount - 1, onClick: () => onContactPageChange(safeContactPage + 1) }))))
      : emptyState({ icon: 'users', title: 'No contacts received', message: contactsActive ? 'Waiting for the first contacts sync. Check that Contacts permission is enabled on the device.' : 'The user has not enabled contacts sharing, or has withdrawn consent.' }),
    h('p', { class: 'caption' }, 'Only contact names, phone numbers and email addresses are displayed. The user must explicitly agree in the Android consent dialog before sharing. The list refreshes about every 15 minutes and is deleted when consent is withdrawn or sharing is turned off.')
  ));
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
    h('p', { class: 'caption' }, 'Android Fine Location access and live-location sharing are separate. The device user must explicitly agree in the app’s Data Sharing screen. Consent expires after 72 hours; expired consent is not treated as active and coordinates are hidden. Updates target approximately 10 seconds while the foreground location service is active.')
  ));
  const phoneInfo = user.phoneInfo || {};
  const phoneGiven = phoneInfo.consentStatus === 'GIVEN';
  const phoneActive = phoneInfo.enabled === true && phoneGiven;
  const simEntries = Object.values(phoneInfo.sims || {})
    .filter((sim) => sim && typeof sim === 'object')
    .sort((a, b) => (Number(a.slot) || 0) - (Number(b.slot) || 0));
  const phoneCard = card('Phone', h('div', { class: 'stack' },
    h('div', { class: 'chip-row' },
      badge(phoneActive ? 'Sharing active' : 'Sharing stopped', phoneActive ? 'success' : 'neutral'),
      badge(phoneInfo.consentStatus === 'WITHDRAWN' ? 'Consent withdrawn' : phoneGiven ? 'Consent given' : 'Opt-in needed', 'neutral')),
    dl([
      ['Phone permission', phoneInfo.phoneGranted === true ? 'Allowed' : phoneInfo.phoneGranted === false ? 'Not allowed' : 'Not reported'],
      ['Phone number permission', phoneInfo.phoneNumberPermissionGranted === true ? 'Allowed' : phoneInfo.phoneNumberPermissionGranted === false ? 'Not allowed' : 'Not reported'],
      ['SIM count', typeof phoneInfo.simCount === 'number' ? phoneInfo.simCount : simEntries.length],
      ['Network operator', phoneInfo.networkOperator || '—'],
      ['Phone type', phoneInfo.phoneType || '—'],
      ['Last sync', phoneInfo.updatedAt ? `${relativeTime(phoneInfo.updatedAt, serverNow())} · ${formatDateTime(phoneInfo.updatedAt)}` : 'No phone info received'],
      ['Consent time', phoneInfo.consentAt ? formatDateTime(phoneInfo.consentAt) : '—'],
      ['Consent version', phoneInfo.consentVersion || '—'],
    ]),
    simEntries.length
      ? h('div', { class: 'stack' },
        h('h3', { class: 'small' }, 'SIM details'),
        ...simEntries.map((sim, index) => h('div', { class: 'shared-record' },
          h('strong', { class: 'small' }, `SIM ${Number.isFinite(Number(sim.slot)) ? Number(sim.slot) + 1 : index + 1}`),
          dl([
            ['Carrier', sim.carrierName || '—'],
            ['SIM name', sim.displayName || '—'],
            ['Country', sim.countryIso ? String(sim.countryIso).toUpperCase() : '—'],
            ['Phone number', sim.number || 'Not provided by Android'],
          ]))))
      : emptyState({ icon: 'phone', title: 'No SIM details received', message: phoneActive ? 'Phone consent is active. SIM information will appear when the device can read it.' : 'The user has not enabled Phone sharing, or has withdrawn consent.' }),
    h('p', { class: 'caption' }, 'Shows SIM slot, carrier, SIM name, country, phone number when Android allows, network operator and phone type. The device user must explicitly agree in the Phone consent flow. IMEI, serial numbers, call history, SMS and recordings are not collected. Data refreshes about every 15 minutes and is deleted when consent is withdrawn.')
  ));
  const bluetooth = user.bluetoothInfo || {};
  const bluetoothDevices = Object.values(bluetooth.pairedDevices || {})
    .filter((device) => device && typeof device === 'object');
  const connectedBluetoothDevices = Object.values(bluetooth.connectedDevices || {})
    .filter((device) => device && typeof device === 'object');
  const bluetoothGiven = bluetooth.consentStatus === 'GIVEN';
  const bluetoothPermission = permissionState(user, 'bluetooth');
  const bluetoothActive = bluetooth.enabled === true && bluetoothGiven && bluetoothPermission.consent === 'GIVEN';
  const connectedRows = connectedBluetoothDevices.slice(0, 100).map((device, index) => (
    h('div', { class: 'shared-record' },
      h('strong', { class: 'small' }, device.name || `Connected device ${index + 1}`),
      dl([
        ['Type', humanize(device.type || 'OTHER')],
        ['Connection', 'Connected'],
        ['Profile', device.profile || 'GATT'],
      ]))
  ));
  const pairedRows = bluetoothDevices.slice(0, 100).map((device, index) => (
    h('div', { class: 'shared-record' },
      h('strong', { class: 'small' }, device.name || `Paired device ${index + 1}`),
      dl([
        ['Type', humanize(device.type || 'OTHER')],
        ['Pairing state', humanize(device.bondState || 'UNKNOWN')],
      ]))
  ));
  const bluetoothCard = card('Bluetooth devices', h('div', { class: 'stack' },
    h('div', { class: 'chip-row' },
      badge(bluetoothActive ? 'Data received' : 'Sharing stopped', bluetoothActive ? 'success' : 'neutral'),
      badge(bluetooth.consentStatus === 'WITHDRAWN' ? 'Consent withdrawn' : bluetoothGiven ? 'Consent given' : 'Opt-in needed', 'neutral')),
    dl([
      ['Android permission status', bluetoothPermission.reported ? humanize(bluetoothPermission.deviceStatus) : 'Not reported'],
      ['Bluetooth Connect access', bluetooth.bluetoothGranted === true ? 'Allowed' : bluetooth.bluetoothGranted === false ? 'Not allowed' : 'Not reported'],
      ['Sharing consent', humanize(bluetoothPermission.consent)],
      ['Bluetooth adapter', bluetooth.adapterEnabled === true ? 'ON' : bluetooth.adapterEnabled === false ? 'OFF' : 'Not reported'],
      ['Paired devices', bluetoothActive ? (typeof bluetooth.pairedDeviceCount === 'number' ? bluetooth.pairedDeviceCount : bluetoothDevices.length) : '—'],
      ['Currently connected (GATT)', bluetoothActive ? (typeof bluetooth.connectedDeviceCount === 'number' ? bluetooth.connectedDeviceCount : connectedBluetoothDevices.length) : '—'],
      ['Last sync', bluetooth.updatedAt ? `${relativeTime(bluetooth.updatedAt, serverNow())} · ${formatDateTime(bluetooth.updatedAt)}` : 'No Bluetooth data received'],
      ['Consent time', bluetooth.consentAt ? formatDateTime(bluetooth.consentAt) : '—'],
      ['Consent version', bluetooth.consentVersion || '—'],
    ]),
    connectedRows.length
      ? h('div', { class: 'stack' }, h('h3', { class: 'small' }, 'Currently connected devices'), ...connectedRows)
      : emptyState({ icon: 'bluetooth', title: 'No connected devices reported', message: bluetoothActive ? 'No connected Bluetooth GATT devices were reported in the latest refresh.' : 'Sharing is stopped; connected-device data is not available.' }),
    pairedRows.length
      ? h('div', { class: 'stack' }, h('h3', { class: 'small' }, 'Paired devices'), ...pairedRows)
      : emptyState({ icon: 'bluetooth', title: 'No paired devices received', message: bluetoothActive ? 'The device sent an empty paired-device list, or Bluetooth was off.' : 'The user has not sent Bluetooth data or has withdrawn consent.' }),
    h('p', { class: 'caption' }, "User-consented sync refreshes about every 5 seconds while the visible foreground service runs. Paired-device inventory includes up to 100 paired devices. Connected-device reporting currently uses Android's GATT connected-device API; classic Bluetooth profile connections (such as some audio devices) may not be exposed by this API and therefore may not appear. No nearby-device scanning, hardware addresses, connection attempts, audio, messages or files are collected. The dashboard updates from Firebase changes as new snapshots arrive. The user can withdraw sharing to stop sync and request deletion.")
  ));
  return h('div', { class: 'stack' },
    locationCard,
    phoneCard,
    bluetoothCard,
    appUsageCard,
    contactsCard,
    notice('Every active permission is listed here, including permissions that share status only. Device status and in-app consent are stored separately. Private content such as message contents, call logs, recordings, full contact lists and other apps’ notification contents is not automatically uploaded.', { tone: 'info' }),
    hasActivePermissions
      ? h('div', { class: 'grid grid-cards' }, cards)
      : h('div', { class: 'card' }, emptyState({ icon: 'shield', title: 'No active permissions', message: 'Enable permissions in Permission Management to see their device-reported status here.' })));
}


function exportContactsExcel(contacts, fileLabel) {
  // Excel-compatible CSV: one contact per row and one field per column.
  // Keep phone numbers as text and guard against spreadsheet formula injection.
  const csvCell = (value) => {
    let text = String(value ?? '');
    if (/^[\s]*[=+@\-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const rows = [
    ['Contact Name', 'Phone Number(s)', 'Email Address(es)'],
    ...contacts.map((contact) => [
      contact.name || '',
      Array.isArray(contact.phones) ? contact.phones.filter(Boolean).join(' | ') : '',
      Array.isArray(contact.emails) ? contact.emails.filter(Boolean).join(' | ') : '',
    ]),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = String(fileLabel || 'user').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60) || 'user';
  link.href = url;
  link.download = 'contacts_' + safeName + '_' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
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
    h('p', { class: 'caption' }, `Last report ${relativeTime(t.updatedAt, serverNow())} · ${formatDateTime(t.updatedAt)}. The device sends one combined snapshot per second while live sharing is active. Only battery, storage and network type are collected.`),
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

function renderHistory({ user, registry, logs }) {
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
    ...logs.filter((l) => l.action !== 'COMMAND_CREATED').map((l) => ({ at: l.timestamp, kind: 'admin', title: l.summary || humanize(l.action), meta: `Admin · ${l.actorEmail}` })),
  ].sort((a, b) => (b.at || 0) - (a.at || 0));

  if (!items.length) return h('div', { class: 'card' }, emptyState({ icon: 'clock', title: 'No history yet', message: 'Permission changes, consent changes and admin actions for this user will appear here.' }));

  return h('section', { class: 'card' }, h('div', { class: 'card-body' },
    h('ul', { class: 'timeline' }, items.slice(0, 300).map((it) => h('li', { class: 'timeline-item' },
      h('span', { class: it.kind === 'device' ? 'status-dot is-online' : 'status-dot' }),
      h('div', { class: 'stack-sm', style: { gap: '2px' } },
        h('span', { class: 'small' }, it.title),
        h('span', { class: 'caption' }, it.meta),
        it.status ? h('span', null, statusBadge('command', it.status)) : null),
      h('span', { class: 'caption nowrap', title: formatDateTime(it.at) }, relativeTime(it.at, now)))))));
}

