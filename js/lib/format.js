/** Pure formatting helpers (no DOM, no Firebase). */

const dtf = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const df = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/**
 * Build an Intl formatter, falling back to the browser default when a locale tag or IANA
 * timezone is invalid (Intl throws RangeError), so a bad option never breaks a whole view.
 */
function safeIntl(Ctor, locale, options, fallback) {
  try {
    return new Ctor(locale, options);
  } catch {
    try {
      const { timeZone, ...rest } = options || {};
      return new Ctor(undefined, rest);
    } catch {
      return fallback;
    }
  }
}

/** Format a UTC epoch-millisecond timestamp in the browser locale/timezone by default. */
export function formatDateTime(ts, { locale, timeZone } = {}) {
  if (!isTs(ts)) return '—';
  const formatter = locale || timeZone
    ? safeIntl(Intl.DateTimeFormat, locale, { dateStyle: 'medium', timeStyle: 'short', ...(timeZone ? { timeZone } : {}) }, dtf)
    : dtf;
  return formatter.format(new Date(ts));
}

export function formatDate(ts, { locale, timeZone } = {}) {
  if (!isTs(ts)) return '—';
  const formatter = locale || timeZone
    ? safeIntl(Intl.DateTimeFormat, locale, { dateStyle: 'medium', ...(timeZone ? { timeZone } : {}) }, df)
    : df;
  return formatter.format(new Date(ts));
}

/** Relative time uses the requested locale or the browser's current locale. */
export function relativeTime(ts, now = Date.now(), locale) {
  if (!isTs(ts)) return '—';
  const diff = ts - now;
  const abs = Math.abs(diff);
  const rtf = safeIntl(Intl.RelativeTimeFormat, locale, { numeric: 'auto' }, new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }));
  const units = [
    ['year', 365 * 864e5], ['month', 30 * 864e5], ['week', 7 * 864e5],
    ['day', 864e5], ['hour', 36e5], ['minute', 6e4],
  ];
  for (const [unit, ms] of units) {
    if (abs >= ms) return rtf.format(Math.round(diff / ms), unit);
  }
  return abs < 45e3 ? rtf.format(0, 'second') : rtf.format(Math.round(diff / 1e3), 'second');
}

export function formatBytes(bytes, locale) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  const maximumFractionDigits = v >= 10 || i === 0 ? 0 : 1;
  return `${safeIntl(Intl.NumberFormat, locale, { maximumFractionDigits }, new Intl.NumberFormat()).format(v)} ${units[i]}`;
}

export function formatPercent(value, locale) {
  return typeof value === 'number' && Number.isFinite(value)
    ? safeIntl(Intl.NumberFormat, locale, { style: 'percent', maximumFractionDigits: 0 }, new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 })).format(value / 100)
    : '—';
}

/** 'USER_APPROVED' -> 'User approved' */
export function humanize(value) {
  if (!value) return '—';
  const s = String(value).replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const SDK_TO_ANDROID = {
  21: '5.0', 22: '5.1', 23: '6', 24: '7.0', 25: '7.1', 26: '8.0', 27: '8.1', 28: '9',
  29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15', 36: '16',
};

export function sdkLabel(sdk) {
  if (typeof sdk !== 'number') return '';
  return SDK_TO_ANDROID[sdk] ? `Android ${SDK_TO_ANDROID[sdk]}` : `API ${sdk}`;
}

export function initials(name, fallback = '?') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback;
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function shortId(id, len = 8) {
  const s = String(id || '');
  return s.length > len + 2 ? `${s.slice(0, len)}…` : s;
}

export function toCsv(rows, columns) {
  const esc = (v) => {
    let s = v == null ? '' : String(v);
    // Neutralise spreadsheet formula injection in text cells (numbers are left as-is).
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => esc(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => esc(c.value(r))).join(',')).join('\n');
  return `${head}\n${body}`;
}

/** Largest epoch-ms a JavaScript Date can represent. */
const MAX_DATE_MS = 8.64e15;

export function isTs(ts) {
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0 && ts <= MAX_DATE_MS;
}
