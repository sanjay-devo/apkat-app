/**
 * Theme preference (per browser): 'system' | 'light' | 'dark'.
 * js/theme-init.js applies it before first paint; this module changes it at runtime.
 */
const KEY = 'apkat.theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set();

export function getThemePreference() {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function resolvedTheme(pref = getThemePreference()) {
  return pref === 'system' ? (media.matches ? 'dark' : 'light') : pref;
}

function apply() {
  const theme = resolvedTheme();
  document.documentElement.dataset.theme = theme;
  for (const fn of listeners) fn(theme, getThemePreference());
}

export function setThemePreference(pref) {
  if (pref === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, pref);
  apply();
}

export function toggleTheme() {
  setThemePreference(resolvedTheme() === 'dark' ? 'light' : 'dark');
}

export function onThemeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

media.addEventListener('change', () => { if (getThemePreference() === 'system') apply(); });
