import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDateTime, formatDate, relativeTime, formatBytes, formatPercent, initials, toCsv, isTs,
} from '../js/lib/format.js';

test('date and time formatting accepts an explicit locale and timezone', () => {
  const timestamp = Date.UTC(2026, 0, 2, 3, 4);
  const expected = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
  }).format(new Date(timestamp));
  assert.equal(formatDateTime(timestamp, { locale: 'en-GB', timeZone: 'Asia/Kolkata' }), expected);
});

test('date formatting accepts an explicit timezone', () => {
  const timestamp = Date.UTC(2026, 0, 2, 3, 4);
  const expected = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium', timeZone: 'America/Los_Angeles',
  }).format(new Date(timestamp));
  assert.equal(formatDate(timestamp, { locale: 'en-US', timeZone: 'America/Los_Angeles' }), expected);
});

test('relative time and numeric values use the selected locale', () => {
  const now = Date.UTC(2026, 0, 2, 3, 4);
  assert.equal(relativeTime(now - 5 * 60_000, now, 'fr-FR'), new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' }).format(-5, 'minute'));
  assert.equal(formatBytes(1.5 * 1024 * 1024, 'de-DE'), '1,5 MB');
  assert.equal(formatPercent(12, 'de-DE'), new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 0 }).format(0.12));
});

test('CSV keeps real newlines and initials split names across locales', () => {
  assert.equal(initials('Ada Lovelace'), 'AL');
  assert.equal(toCsv([{ value: 'one' }, { value: 'two' }], [{ label: 'value', value: (row) => row.value }]), 'value\none\ntwo');
});

test('invalid locale or timezone falls back instead of throwing', () => {
  const ts = Date.UTC(2026, 0, 2, 3, 4);
  assert.doesNotThrow(() => formatDateTime(ts, { timeZone: 'Not/AZone' }));
  assert.doesNotThrow(() => formatDate(ts, { locale: 'not a locale!!' }));
  assert.notEqual(formatDateTime(ts, { timeZone: 'Not/AZone' }), '—');
  assert.doesNotThrow(() => relativeTime(ts, ts + 60e3, 'not a locale!!'));
});

test('out-of-range timestamps render as a dash', () => {
  assert.equal(formatDateTime(9e15), '—');
  assert.equal(isTs(9e15), false);
  assert.equal(isTs(Date.UTC(2026, 0, 1)), true);
});

test('CSV neutralises spreadsheet formulas in text cells only', () => {
  const csv = toCsv([{ a: '=HYPERLINK("x")', b: -5, c: '@cmd' }], [
    { label: 'a', value: (r) => r.a }, { label: 'b', value: (r) => r.b }, { label: 'c', value: (r) => r.c },
  ]);
  const row = csv.split('\n')[1];
  assert.ok(row.startsWith(`"'=HYPERLINK(""x"")"`), row);
  assert.ok(row.includes(',-5,'), row);
  assert.ok(row.endsWith(`'@cmd`), row);
});
