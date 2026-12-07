import { h } from './dom.js';
import { openModal } from './modal.js';
import { field, selectControl } from './form.js';
import { notice } from './feedback.js';
import { toastSuccess } from './toast.js';
import { COMMAND_TYPE, COMMAND_TYPE_LABELS } from '../services/paths.js';
import { createCommand, MAX_EXPIRY_HOURS } from '../services/commands.js';
import { getSettings } from '../services/settings.js';
import { activeRegistry, displayName } from '../lib/model.js';

/**
 * Dialog for sending a request to a user's device.
 * Options come from the registry (active entries only) and the user list.
 */
export function openRequestDialog({ users = [], registry = [], uid = '', permissionId = '', type = COMMAND_TYPE.REQUEST_PERMISSION }) {
  const entries = activeRegistry(registry);
  const registered = users.filter((u) => u.hasDevice || u.uid === uid);

  if (!entries.length) {
    openModal({
      title: 'No active permissions',
      body: notice('Add or enable permissions in Permission Management before sending requests.', { tone: 'warning', iconName: 'alert' }),
      actions: [{ label: 'Go to Permission Management', variant: 'primary', onClick: () => { window.location.hash = '#/permissions'; } }],
      size: 'sm',
    });
    return;
  }

  const userSel = selectControl({
    options: [{ value: '', label: 'Select a user…', disabled: true }, ...registered
      .sort((a, b) => displayName(a).localeCompare(displayName(b)))
      .map((u) => ({ value: u.uid, label: `${displayName(u)}${u.email && u.name ? ` (${u.email})` : ''}` }))],
    value: uid || '',
  });
  if (uid) userSel.disabled = true;

  const typeSel = selectControl({ options: Object.values(COMMAND_TYPE).map((t) => ({ value: t, label: COMMAND_TYPE_LABELS[t] })), value: type });
  const permSel = selectControl({
    options: entries.map((e) => ({ value: e.permissionId, label: `${e.name} · ${e.category}` })),
    value: entries.some((e) => e.permissionId === permissionId) ? permissionId : entries[0].permissionId,
  });
  const message = h('textarea', { class: 'textarea', maxlength: '500', placeholder: 'Optional. Shown to the user on their phone with the request.' });
  const expiry = h('input', { class: 'input', type: 'number', min: '1', max: String(MAX_EXPIRY_HOURS), step: '1', value: String(getSettings().defaultCommandExpiryHours) });

  const fUser = field({ label: 'User', control: userSel, required: true });
  const fType = field({ label: 'Request type', control: typeSel });
  const fPerm = field({ label: 'Permission', control: permSel });
  const fMsg = field({ label: 'Message to user', control: message, span: 2, help: 'Plain text, up to 500 characters.' });
  const fExp = field({ label: 'Expires after (hours)', control: expiry, help: `1–${MAX_EXPIRY_HOURS} hours. Unanswered requests expire automatically.` });

  const body = h('div', { class: 'stack' },
    notice(type === COMMAND_TYPE.REQUEST_DATA_SHARING ? 'This asks the user to review and independently approve a data-sharing category. It does not grant an Android permission or enable sharing.' : 'The request is delivered to the user’s phone. Only the user can grant or deny the Android permission there; the app then reports the real status.', { tone: 'info' }),
    h('div', { class: 'form-grid' }, fUser.el, fType.el, fPerm.el, fExp.el, fMsg.el));

  openModal({
    title: typeSel.value === COMMAND_TYPE.REQUEST_DATA_SHARING ? 'New data-sharing request' : 'New permission request',
    body,
    actions: [
      { label: 'Cancel', variant: 'secondary' },
      { label: 'Send request', variant: 'primary', onClick: async () => {
        const target = userSel.value;
        const hours = Number(expiry.value);
        fUser.setError(target ? '' : 'Choose a user.');
        const badHours = !Number.isInteger(hours) || hours < 1 || hours > MAX_EXPIRY_HOURS;
        fExp.setError(badHours ? `Enter a whole number from 1 to ${MAX_EXPIRY_HOURS}.` : '');
        if (!target || badHours) return false;
        const entry = entries.find((e) => e.permissionId === permSel.value);
        await createCommand({ uid: target, type: typeSel.value, entry, message: message.value, expiresInHours: hours });
        toastSuccess(`${COMMAND_TYPE_LABELS[typeSel.value]} sent for ${entry.name}.`);
        return true;
      } },
    ],
  });
}
