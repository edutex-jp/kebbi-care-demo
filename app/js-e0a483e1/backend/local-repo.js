// 擬似ドライブ：Googleドライブにつなぐ前に、同じ操作を試すための保存先。
// 本物（server/google-repo.mjs）と同じ関数を持つので、つなぎ替えてもアプリは変わらない。
import { sha256Hex, toBytes, randomId } from './crypto.js';
import { readRoster, sheetKey, forTry } from '../core/roster-sheet.js';
import { readXlsx } from '../core/xlsx-read.js';

/** kv は { get, set, del, keys } を持つ保存先（ブラウザでは IndexedDB、試験ではメモリ）。 */
export function memoryKv(init = {}) {
  const m = new Map(Object.entries(init));
  return { get: async (k) => structuredClone(m.get(k)), set: async (k, v) => { m.set(k, structuredClone(v)); }, del: async (k) => { m.delete(k); }, keys: async (p = '') => [...m.keys()].filter((k) => k.startsWith(p)) };
}

/** 端末の登録・回数制限・設定の置き場（AWSでは DynamoDB）。 */
export function kvState(kv, now = Date.now) {
  const live = (row) => (row && (!row.exp || row.exp > now()) ? row.v : undefined);
  let queue = Promise.resolve();
  const once = (job) => (queue = queue.then(job, job));
  return {
    get: async (k) => live(await kv.get(`state:${k}`)),
    set: (k, v, ttlSec = 0) => kv.set(`state:${k}`, { v, exp: ttlSec ? now() + ttlSec * 1000 : 0 }),
    del: (k) => kv.del(`state:${k}`),
    /** 数を足して、足した後の値を返す。 */
    incr: (k, by = 1, ttlSec = 0) => once(async () => {
      const row = await kv.get(`state:${k}`);
      const cur = live(row);
      const v = (Number(cur) || 0) + by;
      await kv.set(`state:${k}`, { v, exp: cur === undefined ? (ttlSec ? now() + ttlSec * 1000 : 0) : row.exp });
      return v;
    }),
    /** まだ使われていない時だけ取り出して消す（登録番号の使い回しを防ぐ）。 */
    take: (k) => once(async () => { const v = live(await kv.get(`state:${k}`)); await kv.del(`state:${k}`); return v; }),
    list: async (prefix) => { const out = []; for (const k of await kv.keys(`state:${prefix}`)) { const v = live(await kv.get(k)); if (v !== undefined) out.push([k.slice(6), v]); } return out; },
  };
}

export function createLocalRepo(kv, { seed, now = Date.now } = {}) {
  let queue = Promise.resolve();
  const once = (job) => (queue = queue.then(job, job));
  const masters = async () => (await kv.get('masters')) || { sites: [], residents: [], staff: [], warnings: [] };
  // 名簿の表：はじめから入っている練習用と、この端末で入れたExcel（端末の外へは出さない）
  const FIRST = 'practice';
  const bookOf = async (id) => { const b = await kv.get(`book:${id}`); if (!b) throw Object.assign(new Error('この表が見つかりません。'), { status: 404, code: 'book' }); return b; };
  const keepFirst = async () => { if (!(await kv.get(`book:${FIRST}`))) await kv.set(`book:${FIRST}`, { id: FIRST, name: '練習用の名簿', modified: new Date(now()).toISOString(), masters: await masters() }); };
  return {
    kind: 'mock',
    async setup() {
      if (!(await kv.get('masters')) && seed) {
        const data = await seed();
        await kv.set('masters', data.masters);
        for (const [site, ops] of Object.entries(data.ops || {})) await kv.set(`ops:${site}`, ops);
      }
      return { ok: true, links: [] };
    },
    async status() { const m = await masters(); return { ok: true, kind: 'mock', name: '練習用のドライブ（この端末の中）', sites: m.sites.length, residents: m.residents.length, staff: m.staff.length, warnings: m.warnings || [], links: [] }; },
    masters,
    async books() {
      const cur = (await kv.get('book')) || FIRST;
      const ids = [...new Set([FIRST, ...(await kv.keys('book:')).map((k) => k.slice(5))])];
      return Promise.all(ids.map(async (id) => { const b = await kv.get(`book:${id}`); return { id, name: b?.name || '練習用の名簿', modified: b?.modified || new Date(now()).toISOString(), url: '', excel: false, current: id === cur }; }));
    },
    async addBook(name, bytes) {
      const sheets = {};
      for (const [title, rows] of Object.entries(await readXlsx(toBytes(bytes)))) { const k = sheetKey(title); if (k && !sheets[k]) sheets[k] = rows; }
      const id = randomId('B').replace(/[^\w-]/g, '');
      await kv.set(`book:${id}`, { id, name: name.replace(/\.xlsx$/i, ''), modified: new Date(now()).toISOString(), sheets });
      return { id, name };
    },
    async readBook(id) { if (id === FIRST) await keepFirst(); const b = await bookOf(id); return { id, name: b.name, masters: b.sheets ? readRoster(b.sheets, now()) : b.masters }; },
    async useBook(id) {
      return once(async () => {
        await keepFirst();
        const b = await bookOf(id);
        // 練習用の名簿に戻す時は、はじめの拠点のまま。入れたExcelは「確認用」の拠点にする
        await kv.set('masters', { ...(b.sheets ? forTry(readRoster(b.sheets, now())) : b.masters), book: { name: b.name, use: b.sheets ? 'try' : 'practice' } });
        await kv.set('book', id);
        return { id, name: b.name };
      });
    },
    async upsertPerson(kind, person, siteName = '') {
      return once(async () => {
        const m = await masters();
        if (!m.sites.some((x) => x.site_id === person.site_id)) m.sites.push({ site_id: person.site_id, name: siteName, kind: '' });
        const list = kind === 'staff' ? m.staff : m.residents, key = kind === 'staff' ? 'staff_id' : 'resident_id';
        const i = list.findIndex((x) => x[key] === person[key]);
        if (i >= 0) list[i] = { ...list[i], ...person }; else list.push({ active: true, own_pin: '', consent: null, aliases: [], ...person });
        await kv.set('masters', m);
      });
    },
    async photos() { return (await kv.get('photos')) || []; },
    async readPhoto(fileId) { const p = await kv.get(`photo:${fileId}`); if (!p) throw Object.assign(new Error('写真が見つかりません'), { status: 404, code: 'photo' }); return p; },
    async savePhoto(kind, id, bytes, mime = 'image/jpeg') {
      return once(async () => {
        const file_id = `photo-${kind}-${id}`;
        await kv.set(`photo:${file_id}`, { bytes: toBytes(bytes), mime });
        const list = ((await kv.get('photos')) || []).filter((p) => p.file_id !== file_id);
        const row = { file_id, kind, id, version: (await sha256Hex(bytes)).slice(0, 24), name: `${id}.jpg`, modified: new Date(now()).toISOString() };
        await kv.set('photos', [...list, row]);
        return row;
      });
    },
    async removePhoto(fileId) { return once(async () => { await kv.del(`photo:${fileId}`); await kv.set('photos', ((await kv.get('photos')) || []).filter((p) => p.file_id !== fileId)); }); },
    async templates() { return (await kv.get('templates')) || {}; },
    async saveTemplates(change) { return once(async () => { const t = change((await kv.get('templates')) || {}); await kv.set('templates', t); return t; }); },
    async ops(site, since = 0, limit = 1500) {
      const all = (await kv.get(`ops:${site}`)) || [];
      const rows = all.slice(since, since + limit);
      return { ops: rows, next: since + rows.length, more: since + rows.length < all.length };
    },
    async appendOps(site, ops) { return once(async () => { await kv.set(`ops:${site}`, [...((await kv.get(`ops:${site}`)) || []), ...ops]); }); },
    async logAi(site, row) { return once(async () => { await kv.set('ai_log', [...((await kv.get('ai_log')) || []), { site, ...row }].slice(-500)); }); },
    async aiLog(site, n = 30) { return ((await kv.get('ai_log')) || []).filter((r) => r.site === site).slice(-n).reverse(); },
    async audioStart(meta) { await kv.set(`up:${meta.site}:${meta.id}`, []); return { site: meta.site, id: meta.id, mime: meta.mime, size: meta.size }; },
    async audioChunk(handle, from, bytes) {
      return once(async () => {
        const key = `up:${handle.site}:${handle.id}`;
        const parts = (await kv.get(key)) || [];
        const have = parts.reduce((n, p) => n + p.length, 0);
        if (from !== have) throw Object.assign(new Error('録音の送信順が違います'), { status: 409, code: 'order' });
        parts.push(toBytes(bytes));
        if (have + bytes.length < handle.size) { await kv.set(key, parts); return { done: false }; }
        const all = new Uint8Array(handle.size);
        parts.reduce((n, p) => { all.set(p, n); return n + p.length; }, 0);
        await kv.set(`audio:${handle.site}:${handle.id}`, { bytes: all, mime: handle.mime });
        await kv.del(key);
        return { done: true };
      });
    },
    async audioRead(site, id, from, len) {
      const a = await kv.get(`audio:${site}:${id}`);
      if (!a) throw Object.assign(new Error('録音が見つかりません'), { status: 404, code: 'audio' });
      return { bytes: a.bytes.slice(from, from + len), size: a.bytes.length, mime: a.mime };
    },
  };
}
