import { h } from './dom.js';
import { humanize } from '../lib/format.js';

/** Status → tone maps. Color carries meaning only. */
const TONES = {
  device: { GRANTED: 'success', DENIED: 'danger', NOT_REQUESTED: 'neutral', UNAVAILABLE: 'outline' },
  consent: { GIVEN: 'success', DECLINED: 'danger', WITHDRAWN: 'warning', NOT_ASKED: 'neutral' },
  command: { PENDING: 'warning', DELIVERED: 'info', USER_APPROVED: 'success', USER_DENIED: 'danger', EXPIRED: 'neutral', CANCELLED: 'outline' },
  risk: { LOW: 'neutral', MEDIUM: 'neutral', HIGH: 'warning', CRITICAL: 'danger' },
  registry: { ACTIVE: 'success', DISABLED: 'neutral', ARCHIVED: 'outline' },
};

const LABELS = {
  device: { NOT_REQUESTED: 'Not requested' },
  consent: { GIVEN: 'Consent given', DECLINED: 'Consent declined', WITHDRAWN: 'Consent withdrawn', NOT_ASKED: 'Not asked' },
  command: { USER_APPROVED: 'Approved', USER_DENIED: 'Denied' },
  risk: { LOW: 'Low risk', MEDIUM: 'Medium risk', HIGH: 'High risk', CRITICAL: 'Critical risk' },
};

export function badge(text, tone = 'neutral', { dot = true, title = '' } = {}) {
  const cls = tone === 'neutral' ? 'badge' : `badge badge-${tone}`;
  return h('span', { class: cls, title: title || null }, dot ? h('span', { class: 'dot', 'aria-hidden': 'true' }) : null, text);
}

export function statusBadge(kind, value, opts) {
  const tone = TONES[kind]?.[value] || 'neutral';
  const label = LABELS[kind]?.[value] || humanize(value);
  return badge(label, tone, opts);
}

export function presenceBadge(user) {
  if (!user.hasDevice) return badge('No device', 'outline');
  return user.online ? badge('Online', 'success') : badge('Offline', 'neutral');
}

export function tag(text) {
  return h('span', { class: 'badge badge-outline' }, text);
}
