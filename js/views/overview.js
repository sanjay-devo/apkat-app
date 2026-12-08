import { PATHS } from '../services/paths.js';
import { serverNow } from '../services/connection.js';
import {
  normalizeUsers, normalizeRegistry, flattenCommands, flattenLogs, computeOverview, displayName, contactLine,
} from '../lib/model.js';
import { relativeTime, formatDateTime, humanize } from '../lib/format.js';
import { h, replace } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { pageHeader } from '../components/controls.js';
import { presenceBadge } from '../components/badges.js';
import { emptyState, skeletonStats, skeletonLine } from '../components/feedback.js';
import { avatar } from '../components/userCell.js';
import { liveRegion } from './shared.js';

export function mount(root) {
  root.appendChild(pageHeader({ title: 'Overview', subtitle: 'Live summary computed from the Realtime Database.' }));
  const host = h('div', { class: 'stack' });
  root.appendChild(host);

  return liveRegion(host, {
    users: PATHS.users(),
    registry: PATHS.registry(),
    commands: PATHS.commands(),
    logs: PATHS.activityLogs(),
  }, (data) => render(host, data), {
    skeleton: () => h('div', { class: 'stack' }, skeletonStats(7), h('div', { class: 'grid grid-2' },
      h('div', { class: 'card card-pad stack' }, skeletonLine('40%', 18), skeletonLine(), skeletonLine(), skeletonLine()),
      h('div', { class: 'card card-pad stack' }, skeletonLine('40%', 18), skeletonLine(), skeletonLine(), skeletonLine()))),
  });
}

function render(host, data) {
  const now = serverNow();
  const users = normalizeUsers(data.users);
  const registry = normalizeRegistry(data.registry);
  const commands = flattenCommands(data.commands);
  const logs = flattenLogs(data.logs).filter((l) => l.actorUid);
  const o = computeOverview({ users, registry, commands, now });
  const usersById = new Map(users.map((u) => [u.uid, u]));

  const stat = (label, value, href, iconName, dot = '') => h(href ? 'a' : 'div', { class: 'stat', href: href || null },
    h('span', { class: 'stat-label' }, dot ? h('span', { class: dot === 'online' ? 'status-dot is-online' : 'status-dot' }) : icon(iconName, { size: 16 }), label),
    h('span', { class: 'stat-value' }, value.toLocaleString()));

  const stats = h('div', { class: 'stats' },
    stat('Total users', o.totalUsers, '#/users', 'users'),
    stat('Total devices', o.totalDevices, '#/monitoring', 'smartphone'),
    stat('Online', o.online, '#/monitoring?status=online', '', 'online'),
    stat('Offline', o.offline, '#/monitoring?status=offline', '', 'offline'),
    stat('Granted permissions', o.granted, '#/permissions', 'check'),
    stat('Denied permissions', o.denied, '#/permissions', 'x'),
    stat('Pending requests', o.pending, '#/requests?status=active', 'send'));

  const recentUsers = h('section', { class: 'card' },
    h('div', { class: 'card-header' }, h('h2', null, 'Recently registered'), h('a', { class: 'btn btn-ghost btn-sm', href: '#/users' }, 'View all')),
    o.recentUsers.length
      ? h('ul', { class: 'list' }, o.recentUsers.map((u) => h('li', null,
        h('a', { class: 'list-item', href: `#/users/${encodeURIComponent(u.uid)}` },
          avatar(u),
          h('span', { class: 'list-item-main' }, h('span', { class: 'small truncate' }, displayName(u)), h('span', { class: 'caption truncate' }, [u.device.manufacturer, u.device.model].filter(Boolean).join(' ') || contactLine(u))),
          h('span', { class: 'stack-sm', style: { alignItems: 'flex-end', gap: '2px' } }, presenceBadge(u), h('span', { class: 'caption', title: formatDateTime(u.createdAt) }, relativeTime(u.createdAt, now)))))))
      : emptyState({ icon: 'users', title: 'No users registered yet', message: 'Users appear here when the Android app registers a device.' }));

  const recentLogs = h('section', { class: 'card' },
    h('div', { class: 'card-header' }, h('h2', null, 'Recent admin activity'), h('a', { class: 'btn btn-ghost btn-sm', href: '#/logs' }, 'View all')),
    logs.length
      ? h('ul', { class: 'list' }, logs.slice(0, 8).map((l) => h('li', { class: 'list-item' },
        h('span', { class: 'list-item-main' },
          h('span', { class: 'small' }, l.summary || humanize(l.action)),
          h('span', { class: 'caption truncate' }, [l.actorEmail, l.targetUid ? `→ ${displayName(usersById.get(l.targetUid) || { uid: l.targetUid })}` : ''].filter(Boolean).join(' '))),
        h('span', { class: 'caption nowrap', title: formatDateTime(l.timestamp) }, relativeTime(l.timestamp, now)))))
      : emptyState({ icon: 'list', title: 'No admin activity yet', message: 'Admin actions are recorded here automatically.' }));

  const breakdown = h('section', { class: 'card' },
    h('div', { class: 'card-header' }, h('h2', null, 'Device-reported permission status'), h('span', { class: 'caption' }, `${o.totalDevices} device${o.totalDevices === 1 ? '' : 's'}`)),
    o.perPermission.length
      ? h('div', { class: 'table-scroll' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Permission', 'Granted', 'Denied', 'Not requested', 'Unavailable', 'Distribution'].map((t, i) => h('th', { class: i > 0 && i < 5 ? 'align-right' : null }, t)))),
        h('tbody', null, o.perPermission.map(({ entry, counts, total }) => h('tr', null,
          h('td', null, h('span', { class: 'row', style: { flexWrap: 'nowrap' } }, icon(entry.icon || 'shield', { size: 16 }), entry.name)),
          h('td', { class: 'align-right' }, counts.GRANTED),
          h('td', { class: 'align-right' }, counts.DENIED),
          h('td', { class: 'align-right' }, counts.NOT_REQUESTED),
          h('td', { class: 'align-right' }, counts.UNAVAILABLE),
          h('td', null, distributionBar(counts, total)))))))
      : emptyState({ icon: 'shield', title: 'No active permissions in the registry', message: 'Seed or add permissions in Permission Management.', action: { label: 'Open Permission Management', onClick: () => { window.location.hash = '#/permissions'; } } }));

  replace(host, stats, h('div', { class: 'grid grid-2' }, recentUsers, recentLogs), breakdown);
}

function distributionBar(counts, total) {
  if (!total) return h('span', { class: 'caption' }, 'No devices');
  const seg = (n, cls, label) => (n ? h('span', { class: cls, style: { width: `${(n / total) * 100}%` }, title: `${label}: ${n}` }) : null);
  return h('div', { class: 'bar', role: 'img', 'aria-label': `${counts.GRANTED} granted, ${counts.DENIED} denied of ${total}` },
    seg(counts.GRANTED, 'seg-success', 'Granted'),
    seg(counts.DENIED, 'seg-danger', 'Denied'),
    seg(counts.UNAVAILABLE, 'seg-neutral', 'Unavailable'));
}
