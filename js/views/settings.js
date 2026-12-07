import { PATHS, ROOT, SCHEMA_VERSION } from '../services/paths.js';
import { getCurrentAdmin } from '../services/auth.js';
import { normalizeSettings, saveSettings, previewRetention, runRetentionCleanup } from '../services/settings.js';
import { getThemePreference, setThemePreference } from '../services/theme.js';
import { listenerStats } from '../services/listeners.js';
import { normalizeUsers, displayName } from '../lib/model.js';
import { formatDateTime } from '../lib/format.js';
import { h, replace } from '../components/dom.js';
import { pageHeader, button, segmented, withBusy } from '../components/controls.js';
import { field, selectControl } from '../components/form.js';
import { badge } from '../components/badges.js';
import { notice } from '../components/feedback.js';
import { confirmDialog } from '../components/modal.js';
import { toastSuccess, toast } from '../components/toast.js';
import { confirmDeleteUser } from './users.js';
import { liveRegion } from './shared.js';

const section = (title, description, ...content) => h('section', { class: 'card' },
  h('div', { class: 'card-header' }, h('div', { class: 'stack-sm', style: { gap: '2px' } }, h('h2', null, title), description ? h('p', { class: 'caption' }, description) : null)),
  h('div', { class: 'card-body stack' }, content));

export function mount(root) {
  const admin = getCurrentAdmin();
  const host = h('div', { class: 'stack' });
  root.append(pageHeader({ title: 'Admin Settings', subtitle: 'Appearance, data retention, account deletion and integration readiness.' }), host);

  // Built once; only the data-dependent parts refresh on updates.
  const appearance = section('Appearance', 'Saved in this browser.',
    segmented({
      label: 'Theme',
      value: getThemePreference(),
      options: [{ value: 'system', label: 'System' }, { value: 'light', label: 'Light', icon: 'sun' }, { value: 'dark', label: 'Dark', icon: 'moon' }],
      onChange: setThemePreference,
    }));

  const retentionInput = h('input', { class: 'input', type: 'number', min: '1', max: '3650', step: '1' });
  const expiryInput = h('input', { class: 'input', type: 'number', min: '1', max: '720', step: '1' });
  const fRetention = field({ label: 'Data retention (days)', control: retentionInput, help: 'Activity logs, finished requests and device history older than this are removed by cleanup. 1–3650.' });
  const fExpiry = field({ label: 'Default request expiry (hours)', control: expiryInput, help: 'Pre-filled when sending a request. 1–720.' });
  const settingsMeta = h('p', { class: 'caption' });
  let dirty = false;
  retentionInput.addEventListener('input', () => { dirty = true; });
  expiryInput.addEventListener('input', () => { dirty = true; });

  const saveBtn = button('Save settings', { variant: 'primary' });
  saveBtn.addEventListener('click', () => withBusy(saveBtn, async () => {
    const days = Number(retentionInput.value);
    const hours = Number(expiryInput.value);
    const badDays = !Number.isInteger(days) || days < 1 || days > 3650;
    const badHours = !Number.isInteger(hours) || hours < 1 || hours > 720;
    fRetention.setError(badDays ? 'Enter a whole number from 1 to 3650.' : '');
    fExpiry.setError(badHours ? 'Enter a whole number from 1 to 720.' : '');
    if (badDays || badHours) return;
    await saveSettings({ dataRetentionDays: days, defaultCommandExpiryHours: hours });
    dirty = false;
    toastSuccess('Settings saved.');
  }));

  const cleanupBtn = button('Run cleanup now', { variant: 'secondary', iconName: 'trash' });
  cleanupBtn.addEventListener('click', () => withBusy(cleanupBtn, async () => {
    const days = Number(retentionInput.value);
    if (!Number.isInteger(days) || days < 1) { fRetention.setError('Enter a valid number of days first.'); return; }
    const { counts } = await previewRetention(days);
    const total = counts.logs + counts.commands + counts.history;
    if (!total) { toast(`Nothing is older than ${days} days.`); return; }
    await confirmDialog({
      title: 'Delete old data?',
      message: `This permanently deletes ${counts.logs} activity log entries, ${counts.commands} finished requests and ${counts.history} device history entries older than ${days} days. Active requests are never removed.`,
      confirmLabel: 'Delete old data',
      onConfirm: async () => {
        const done = await runRetentionCleanup(days);
        toastSuccess(`Removed ${done.logs + done.commands + done.history} old records.`);
      },
    });
  }));

  const retention = section('Data retention', 'Stored in systemSettings and applied when you run cleanup.',
    h('div', { class: 'form-grid' }, fRetention.el, fExpiry.el),
    settingsMeta,
    h('div', { class: 'row' }, saveBtn, cleanupBtn));

  const userSelectHost = h('div');
  const deletion = section('Account deletion', 'Permanently delete everything stored for one user.',
    notice('Deletes the user’s profile, device, permission states, consent, telemetry, history and requests from the database, and records the deletion in the audit log. Their Firebase Authentication account must be removed separately in the Firebase console (Authentication → Users).', { tone: 'warning', iconName: 'alert' }),
    userSelectHost);

  const fcmHost = h('div', { class: 'stack' });
  const fcm = section('Firebase Cloud Messaging readiness', 'Push delivery for requests is integration-ready.', fcmHost);

  const adminSection = section('Your admin account', '',
    h('dl', { class: 'dl' },
      h('dt', null, 'Email'), h('dd', null, admin?.email || '—'),
      h('dt', null, 'Admin UID'), h('dd', { class: 'kbd-id' }, admin?.uid || '—'),
      h('dt', null, 'Role'), h('dd', null, admin?.role || 'admin'),
      h('dt', null, 'Status'), h('dd', null, badge('Active', 'success'))),
    notice('Admins cannot add or change admins from the dashboard. The Security Rules make /deviceManagement/admins read-only to clients; add or disable admins in the Firebase console (see README).', { tone: 'neutral' }));

  const dbHost = h('div');
  const database = section('Database', 'Contract between this dashboard and the Android app.', dbHost);

  replace(host, appearance, retention, deletion, fcm, adminSection, database);

  const regionHost = h('div');
  host.appendChild(regionHost);

  return liveRegion(regionHost, { settings: PATHS.systemSettings(), users: PATHS.users() }, (data) => {
    const s = normalizeSettings(data.settings);
    if (!dirty) {
      retentionInput.value = String(s.dataRetentionDays);
      expiryInput.value = String(s.defaultCommandExpiryHours);
    }
    settingsMeta.textContent = s.updatedAt ? `Last saved ${formatDateTime(s.updatedAt)}.` : 'Using defaults — settings have not been saved yet.';

    const users = normalizeUsers(data.users).sort((a, b) => displayName(a).localeCompare(displayName(b)));
    if (!users.length) {
      replace(userSelectHost, h('p', { class: 'caption' }, 'No users to delete.'));
    } else {
      const prev = userSelectHost.querySelector('select')?.value || '';
      const sel = selectControl({ options: [{ value: '', label: 'Select a user…' }, ...users.map((u) => ({ value: u.uid, label: `${displayName(u)} · ${u.uid}` }))], value: users.some((u) => u.uid === prev) ? prev : '' });
      const del = button('Delete user data', { variant: 'danger-outline', iconName: 'trash', onClick: () => {
        const u = users.find((x) => x.uid === sel.value);
        if (!u) { toast('Choose a user first.', { tone: 'warning' }); return; }
        confirmDeleteUser(u);
      } });
      replace(userSelectHost, h('div', { class: 'row', style: { alignItems: 'flex-end' } }, h('div', { style: { flex: '1 1 280px' } }, field({ label: 'User', control: sel }).el), del));
    }

    const devices = users.filter((u) => u.hasDevice);
    const withToken = devices.filter((u) => u.device.hasFcmToken).length;
    replace(fcmHost,
      h('dl', { class: 'dl' },
        h('dt', null, 'Devices with an FCM token'), h('dd', null, `${withToken} of ${devices.length}`),
        h('dt', null, 'Token location'), h('dd', { class: 'kbd-id' }, `${ROOT}/users/{uid}/device/fcmToken`),
        h('dt', null, 'Realtime delivery'), h('dd', null, 'Active today: the app listens to commands/{uid} while running.')),
      h('ul', { class: 'small', style: { margin: '0', paddingLeft: '18px' } },
        h('li', null, 'The Android app writes its FCM registration token to device/fcmToken (and fcmTokenUpdatedAt) on start and in onNewToken.'),
        h('li', null, 'To wake the app when it is closed, deploy a Cloud Function triggered on commands/{uid}/{commandId} create that sends a data message to that token. Sending requires server credentials, which must never be in this web app.'),
        h('li', null, 'The data message should carry only the commandId; the app then reads the command from the database, so the rules still govern access.')));

    replace(dbHost, h('dl', { class: 'dl' },
      h('dt', null, 'Root path'), h('dd', { class: 'kbd-id' }, `/${ROOT}`),
      h('dt', null, 'Schema version (dashboard)'), h('dd', null, String(SCHEMA_VERSION)),
      h('dt', null, 'Schema version (stored)'), h('dd', null, s.schemaVersion == null ? 'Not written yet (saved with settings)' : String(s.schemaVersion)),
      h('dt', null, 'Active listeners'), h('dd', null, String(listenerStats().count))));
  }, { skeleton: () => h('span') });
}
