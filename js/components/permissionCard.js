import { h } from './dom.js';
import { icon, hasIcon } from './icons.js';
import { statusBadge, badge, tag } from './badges.js';
import { switchControl, button } from './controls.js';
import { formatDateTime, sdkLabel, humanize } from '../lib/format.js';
import { COMMAND_TYPE_LABELS } from '../services/paths.js';

/**
 * Renders ONE registry entry for ONE user. It knows nothing about specific
 * permissions: everything shown comes from the registry entry and the
 * device-reported state, so new registry entries render automatically.
 *
 * props: { entry, state, pending, supported, onToggleFeature(bool), onRequest(), onExplain(), onCancel(cmd) }
 */
export function permissionCard({ entry, state, pending = null, supported = true, onToggleFeature, onRequest, onExplain, onCancel }) {
  const glyph = hasIcon(entry.icon) ? icon(entry.icon, { size: 20 }) : h('span', null, (entry.name[0] || '?').toUpperCase());
  const sdkRange = [entry.minSdk && `${sdkLabel(entry.minSdk)}+`, entry.maxSdk && `≤ ${sdkLabel(entry.maxSdk)}`].filter(Boolean).join(' · ');

  const pendingNode = pending
    ? h('span', { class: 'row', style: { justifyContent: 'flex-end', gap: '6px' } },
      statusBadge('command', pending.status === 'DELIVERED' ? 'DELIVERED' : 'PENDING'),
      h('span', { class: 'caption' }, COMMAND_TYPE_LABELS[pending.type] || humanize(pending.type)))
    : h('span', { class: 'muted' }, 'None');

  const deviceNode = !supported
    ? badge('Not on this Android version', 'outline')
    : state.reported ? statusBadge('device', state.deviceStatus) : badge('Not reported', 'neutral');

  const actions = pending
    ? [button('Cancel request', { variant: 'secondary', onClick: () => onCancel(pending) })]
    : [button('Request', { variant: 'soft', iconName: 'send', disabled: !supported || state.deviceStatus === 'UNAVAILABLE', onClick: onRequest,
      title: !supported ? 'Not available on this device’s Android version' : 'Ask the user to grant this on their device' })];
  actions.push(button('Explain', { variant: 'secondary', iconName: 'message', onClick: onExplain, title: 'Show an explanation on the user’s phone' }));

  return h('article', { class: 'card perm-card', 'aria-label': entry.name },
    h('div', { class: 'perm-head' },
      h('div', { class: 'perm-icon', 'aria-hidden': 'true' }, glyph),
      h('div', { class: 'perm-title' },
        h('h3', { class: 'truncate' }, entry.name),
        h('span', { class: 'caption truncate', title: entry.androidPermission || null }, [entry.category, entry.androidPermission].filter(Boolean).join(' · '))),
      statusBadge('risk', entry.riskLevel, { dot: false })),
    entry.description ? h('p', { class: 'perm-desc' }, entry.description) : null,
    (entry.requiresSpecialSettings || sdkRange || entry.permissionType)
      ? h('div', { class: 'perm-tags' },
        tag(humanize(entry.permissionType)),
        entry.requiresSpecialSettings ? tag('Special settings') : null,
        sdkRange ? tag(sdkRange) : null)
      : null,
    h('dl', { class: 'perm-rows' },
      h('dt', null, 'Device status'), h('dd', null, deviceNode),
      h('dt', null, 'User consent'), h('dd', null, statusBadge('consent', state.consent)),
      h('dt', null, 'Last updated'), h('dd', { class: 'caption' }, formatDateTime(state.updatedAt)),
      h('dt', null, 'Pending request'), h('dd', null, pendingNode)),
    h('div', { class: 'perm-feature' },
      switchControl({
        checked: state.featureEnabled,
        label: 'App feature enabled',
        srLabel: `App feature for ${entry.name}`,
        disabled: !supported,
        onChange: onToggleFeature,
      }),
      h('span', { class: 'caption' }, state.featureSet
        ? `Feature flag set ${formatDateTime(state.featureUpdatedAt)}. This does not grant or revoke the Android permission.`
        : 'Feature flag not set. This does not grant or revoke the Android permission.')),
    h('div', { class: 'perm-actions' }, actions));
}
