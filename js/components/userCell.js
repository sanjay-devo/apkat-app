import { h } from './dom.js';
import { initials } from '../lib/format.js';
import { displayName, contactLine } from '../lib/model.js';

export function avatar(user, { large = false } = {}) {
  return h('span', { class: large ? 'avatar avatar-lg' : 'avatar', 'aria-hidden': 'true' },
    initials(user.name || user.email || user.phone, '?'),
    user.hasDevice ? h('span', { class: user.online ? 'status-dot is-online' : 'status-dot' }) : null);
}

/** Avatar + name + secondary line. */
export function userCell(user, secondary = contactLine(user)) {
  return h('div', { class: 'user-cell' },
    avatar(user),
    h('div', { class: 'user-cell-text' },
      h('span', { class: 'truncate' }, displayName(user)),
      secondary ? h('span', { class: 'caption truncate' }, secondary) : null));
}

/** Compact reference to a user who may no longer exist (e.g. in logs). */
export function userRef(uid, usersById) {
  if (!uid) return h('span', { class: 'muted' }, 'System');
  const u = usersById.get(uid);
  return h('a', { href: `#/users/${encodeURIComponent(uid)}`, class: 'user-cell', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'user-cell-text' },
      h('span', { class: 'truncate' }, u ? displayName(u) : 'Deleted user'),
      h('span', { class: 'caption kbd-id truncate' }, uid)));
}
