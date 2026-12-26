// ドライブとの同期。書いた記録は先にこの端末へ残し、電波がある時に送る。ほかの端末の記録は定期的に受け取る。
import { api, sessionToken } from './api.js';
import { setFeatures } from './features.js';
import { applyOp } from '../core/ops.js';
import { db, outbox, saveMasters, applyRemote, getMeta, setActor } from '../store.js';

const CHUNK = 3 * 1024 * 1024; // Googleドライブの分割送信は256KBの倍数で送る
const EVERY = 30000;
export const syncState = { status: 'idle', waiting: 0, failed: [], at: null, message: '' };
const tell = (patch) => { Object.assign(syncState, patch); globalThis.dispatchEvent(new CustomEvent('kc-sync', { detail: syncState })); };
let site = '', timer = null, running = null, again = false;

async function sendAudio(o) {
  const row = await db.get('audio', o.data.id);
  if (!row) return true; // 録音が端末から消えている時は、送れるものがない
  const parts = (row.parts || (row.blob ? [row.blob] : [])).filter((p) => p.size);
  if (!parts.length) return true;
  // 途中で止めて録り足した録音は、つながった順に別々のファイルとして送る
  for (let i = 0; i < parts.length; i++) {
    const id = i ? `${row.id}-p${i + 1}` : row.id;
    const { upload } = await api('/v1/audio/start', { method: 'POST', json: { id, mime: parts[i].type || 'audio/webm', size: parts[i].size } });
    for (let from = 0; from < parts[i].size; from += CHUNK) await api(`/v1/audio/chunk?from=${from}`, { method: 'PUT', body: parts[i].slice(from, from + CHUNK), headers: { 'x-kc-upload': upload, 'content-type': 'application/octet-stream' }, timeout: 90000 });
  }
  return true;
}

async function push() {
  const all = await outbox.all();
  const queue = all.filter((o) => !o.rejected);
  tell({ waiting: queue.length, failed: all.filter((o) => o.rejected) });
  const events = queue.filter((o) => o.type !== 'audio');
  for (let i = 0; i < events.length; i += 50) {
    const part = events.slice(i, i + 50);
    const r = await api('/v1/ops', { method: 'POST', json: { ops: part.map(({ op, at, type, actor, data }) => ({ op, at, type, actor, data })) }, timeout: 40000 });
    const done = new Set(r.accepted);
    await outbox.remove(part.filter((o) => done.has(o.op)).map((o) => o.n));
    const bad = new Map((r.rejected || []).map((x) => [x.op, x.reason]));
    // 断られた記録は捨てずに残し、理由を画面で知らせる
    if (bad.size) await outbox.mark(part.filter((o) => bad.has(o.op)).map((o) => ({ ...o, rejected: bad.get(o.op) })));
  }
  for (const o of queue.filter((x) => x.type === 'audio')) if (await sendAudio(o)) await outbox.remove([o.n]);
  const rest = await outbox.all();
  tell({ waiting: rest.filter((o) => !o.rejected).length, failed: rest.filter((o) => o.rejected) });
}
async function pull() {
  const key = `sync:${site}`;
  let changed = 0;
  for (let i = 0; i < 40; i++) {
    const since = Number(await getMeta(key)) || 0;
    const r = await api(`/v1/ops?since=${since}`, { timeout: 40000 });
    if (r.ops.length || r.next !== since) changed += await applyRemote(r.ops, applyOp, key, r.next);
    if (!r.more) break;
  }
  return changed;
}

/** 送って、受け取る。同時に何度呼んでも1つずつ動く。 */
export function syncNow() {
  if (!sessionToken.get() || !site) return Promise.resolve(false);
  if (running) { again = true; return running; }
  running = (async () => {
    tell({ status: 'busy' });
    try {
      await push();
      const changed = await pull();
      tell({ status: syncState.waiting ? 'waiting' : 'ok', at: new Date().toISOString(), message: '' });
      if (changed) globalThis.dispatchEvent(new CustomEvent('kc-synced', { detail: { changed } }));
      return true;
    } catch (e) {
      tell({ status: e.code === 'offline' || e.code === 'timeout' ? 'offline' : 'error', waiting: (await outbox.all().catch(() => [])).filter((o) => !o.rejected).length, message: e.message });
      return false;
    } finally { running = null; if (again) { again = false; setTimeout(syncNow, 300); } }
  })();
  return running;
}
const tick = () => { if (!document.hidden) syncNow(); };
const soon = () => { clearTimeout(soon.t); soon.t = setTimeout(syncNow, 400); };

/** ログインの直後：名簿とつながっている機能を受け取り、記録をそろえる。 */
export async function startSync(actor) {
  const b = await api('/v1/bootstrap', { timeout: 40000 });
  setFeatures(b.features);
  await saveMasters(b);
  site = b.sites[0].site_id;
  setActor(actor);
  clearInterval(timer);
  timer = setInterval(tick, EVERY);
  window.addEventListener('kc-outbox', soon);
  window.addEventListener('online', soon);
  document.addEventListener('visibilitychange', tick);
  await syncNow();
  return b;
}
export function stopSync() {
  clearInterval(timer);
  site = '';
  window.removeEventListener('kc-outbox', soon);
  window.removeEventListener('online', soon);
  document.removeEventListener('visibilitychange', tick);
  tell({ status: 'idle', waiting: 0, failed: [], message: '' });
}
export async function refreshMasters() { const b = await api('/v1/bootstrap'); setFeatures(b.features); await saveMasters(b); return b; }

/** ほかの端末の録音を受け取り、この端末で聞けるようにする。 */
export async function fetchAudio(id) {
  const parts = [];
  for (let i = 1; i <= 30; i++) {
    const name = i === 1 ? id : `${id}-p${i}`;
    const chunks = [];
    let from = 0, mime = 'audio/webm';
    try {
      for (;;) { const r = await api(`/v1/audio/${name}?from=${from}`, { expect: 'bytes', timeout: 60000 }); chunks.push(r.bytes); from += r.bytes.length; mime = r.mime || mime; if (from >= r.size || !r.bytes.length) break; }
    } catch (e) { if (i > 1 && e.status === 404) break; if (e.status === 404) return null; throw e; }
    parts.push(new Blob(chunks, { type: mime }));
  }
  const row = { id, parts };
  await db.put('audio', row).catch(() => {});
  return row;
}
