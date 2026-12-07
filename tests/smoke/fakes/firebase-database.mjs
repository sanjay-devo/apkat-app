// In-memory fake of the RTDB modular API surface used by the dashboard.
export const store = globalThis.__store || (globalThis.__store = { data: {}, listeners: new Set(), writes: [] });

const parts = (p) => p.split('/').filter(Boolean);
function getAt(path) {
  if (path === '.info/connected') return true;
  if (path === '.info/serverTimeOffset') return 0;
  let cur = store.data;
  for (const k of parts(path)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[k]; }
  return cur === undefined ? null : JSON.parse(JSON.stringify(cur));
}
function resolve(v) {
  if (v && typeof v === 'object') {
    if (v['.sv'] === 'timestamp') return Date.now();
    const o = {};
    for (const [k, x] of Object.entries(v)) { const r = resolve(x); if (r !== null && r !== undefined) o[k] = r; }
    return Object.keys(o).length ? o : null;
  }
  return v;
}
function setAt(path, value) {
  const ks = parts(path);
  let cur = store.data;
  for (let i = 0; i < ks.length - 1; i++) { if (typeof cur[ks[i]] !== 'object' || cur[ks[i]] === null) cur[ks[i]] = {}; cur = cur[ks[i]]; }
  const v = resolve(value);
  if (v === null) delete cur[ks.at(-1)]; else cur[ks.at(-1)] = v;
}
function notify() { for (const l of store.listeners) queueMicrotask(() => l.cb({ val: () => getAt(l.path) })); }

export const getDatabase = () => ({});
export const ref = (_db, path = '') => ({ path, key: parts(path).at(-1) });
export const serverTimestamp = () => ({ '.sv': 'timestamp' });
let n = 0;
export const push = (r) => ({ key: `k${Date.now().toString(36)}${(n++).toString(36).padStart(4, '0')}` });
export async function get(r) { return { val: () => getAt(r.path), exists: () => getAt(r.path) != null }; }
export async function update(r, changes) {
  for (const [k, v] of Object.entries(changes)) setAt(`${r.path}/${k}`, v);
  store.writes.push(changes);
  notify();
}
export function onValue(r, cb) {
  const l = { path: r.path, cb };
  store.listeners.add(l);
  queueMicrotask(() => cb({ val: () => getAt(r.path) }));
  return () => store.listeners.delete(l);
}
