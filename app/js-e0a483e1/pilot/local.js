// 実証モードは、開くだけで使える。ふだんは、AWSで動くものと同じコード（js/backend/service.js）を、この端末の中で動かす。
//  ・練習の入れ物 … はじめから入っている架空の名簿。外へは何も送らない
//  ・ドライブの控え … はじめの1回だけ番号を入れて「Googleドライブに接続する」と使う。名簿と記録の写しをこの端末に置く
// つなぐまでは、AWS（中継サーバー）を1回も呼ばない。つないだ後は、記録を保存した時と、開いている間の30秒ごとに、
// 自動で送り、受け取る（exchange の quick）。電波がない時は端末にため、つながった時に送る。
import { createService } from '../backend/service.js';
import { createLocalRepo, kvState } from '../backend/local-repo.js';
import { trialSeed } from '../backend/trial-seed.js';
import { randomId, toText } from '../backend/crypto.js';
import { TRIAL_ADMIN } from './trial-info.js';

const CHUNK = 3 * 1024 * 1024;
function browserKv(name) {
  let dbp;
  const open = () => (dbp ||= new Promise((ok, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
  const run = async (mode, fn) => { const db = await open(); return new Promise((ok, no) => { const t = db.transaction('kv', mode); const r = fn(t.objectStore('kv')); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
  return { get: (k) => run('readonly', (s) => s.get(k)), set: (k, v) => run('readwrite', (s) => s.put(v, k)), del: (k) => run('readwrite', (s) => s.delete(k)), keys: async (p = '') => (await run('readonly', (s) => s.getAllKeys())).filter((k) => String(k).startsWith(p)) };
}
const jsonOf = (body) => { try { return JSON.parse(toText(body || new Uint8Array())) || {}; } catch { return {}; } };
const bytesOf = (v) => new TextEncoder().encode(JSON.stringify(v));
const fail = (code, message, status = 409, extra = {}) => Object.assign(new Error(message), { code, status, extra });
const OFFLINE = '電波が届かないため、ドライブにつながりませんでした。記録はこの端末に残っています。';

/** @param {string} driveApi 中継サーバーのアドレス（空なら、つなぐ機能を出さない） */
export async function startLocal(driveApi = '', { kvs = [browserKv('kebbi-care-trial'), browserKv('kebbi-care-drive')], fetchImpl = (...a) => fetch(...a), notify = () => globalThis.dispatchEvent?.(new CustomEvent('kc-link')) } = {}) {
  async function box(kv, { practice }) {
    let signKey = await kv.get('signKey');
    if (!signKey) { signKey = randomId() + randomId() + randomId(); await kv.set('signKey', signKey); }
    // 控えの管理の操作は、本物の管理コードを中継サーバーで確かめてから行う。端末の中だけの合い言葉は、だれにも見せない
    const adminCode = practice ? TRIAL_ADMIN : signKey;
    const state = kvState(kv), repo = createLocalRepo(kv, practice ? { seed: trialSeed } : {});
    const service = createService({ repo, state, secrets: async () => ({ signKey, adminCode, llmKey: '' }), options: { trial: practice, allowBrowserStt: practice, sessionHours: 12 } });
    await service.ready();
    return { kv, repo, state, service, adminCode };
  }
  const practice = await box(kvs[0], { practice: true });
  let copy = await box(kvs[1], { practice: false });
  let link = (await copy.kv.get('link')) || null; // { device, site, label, since, last, features }
  let remote = null; // { session, until, admin } … この画面を開いている間だけ覚える
  let busy = null;
  const saveLink = async (patch) => { link = { ...link, ...patch }; await copy.kv.set('link', link); };

  // ---------------------------------------------------------------- 中継サーバーを呼ぶ
  async function call(path, { method = 'GET', json, body, headers = {}, auth = true, timeout = 60000 } = {}) {
    let r;
    try {
      r = await fetchImpl(driveApi + path, { method, headers: { ...headers, ...(link?.device ? { 'x-kc-device': link.device } : {}), ...(auth && remote ? { authorization: `Bearer ${remote.session}` } : {}), ...(json !== undefined ? { 'content-type': 'application/json' } : {}) }, body: json !== undefined ? JSON.stringify(json) : body || undefined, signal: AbortSignal.timeout(timeout), redirect: 'error', cache: 'no-store' });
    } catch { throw fail('offline', OFFLINE, 503); }
    const isJson = (r.headers.get('content-type') || '').includes('json');
    const out = { status: r.status, json: isJson ? await r.json().catch(() => null) : null, bytes: isJson ? null : new Uint8Array(await r.arrayBuffer()), mime: r.headers.get('content-type') || '', headers: { 'x-kc-size': r.headers.get('x-kc-size') || undefined, 'x-kc-version': r.headers.get('x-kc-version') || undefined } };
    if (out.status === 401 && out.json?.code === 'device') await lost(out.json);
    return out;
  }
  const good = (r) => { if (r.status >= 200 && r.status < 300) return r.json; throw fail(r.json?.code || 'server', r.json?.message || '中継サーバーで処理できませんでした。少し待って、もう一度お試しください。', r.status, r.json || {}); };
  /** 端末の登録が使えなくなった時。管理者が止めた端末では、控えを消す。 */
  async function lost(why) {
    if (!link) return;
    if (why.revoked) { await wipe(); throw fail('unlinked', '管理者がこの端末を止めたため、ドライブの控えを消しました。', 401); }
    await saveLink({ broken: true }); notify();
    throw fail('relink', 'ドライブの名簿が入れ替わりました。管理コードか登録番号を入れて、つなぎ直してください。', 409);
  }
  async function open({ actor = '', code } = {}) {
    if (code === undefined && remote && remote.until > Date.now() + 60e3) return;
    const r = good(await call('/v1/link/open', { method: 'POST', json: { actor, ...(code !== undefined ? { code } : {}) }, auth: false }));
    remote = { session: r.session, until: Date.parse(r.expires), admin: r.admin_until ? Date.parse(r.admin_until) : 0 };
    await saveLink({ features: r.features, site: r.site, broken: false });
  }

  // ---------------------------------------------------------------- 受け取る・送る
  async function pullRoster() {
    const r = good(await call('/v1/link/roster'));
    await copy.kv.set('masters', r.masters);
    await copy.kv.set('templates', r.templates);
    await copy.kv.set('photos', r.photos);
    copy.service.refresh();
    await saveLink({ features: r.features });
    return r.masters;
  }
  const known = async () => new Set((await copy.kv.get('known')) || []);
  const localOps = async () => (await copy.kv.get(`ops:${link.site.id}`)) || [];
  const refused = async () => (await copy.kv.get('refused')) || [];
  const unsent = async () => { const k = await known(), no = new Set((await refused()).map((x) => x.op)); return (await localOps()).filter((o) => !k.has(o.op) && !no.has(o.op)); };
  const unsentAudio = async () => { const done = new Set((await copy.kv.get('audioSent')) || []), head = `audio:${link.site.id}:`; return (await copy.kv.keys(head)).map((k) => k.slice(head.length)).filter((id) => !done.has(id)); };
  async function pushOps() {
    let sent = 0;
    const list = await unsent();
    for (let i = 0; i < list.length; i += 50) {
      const part = list.slice(i, i + 50);
      const r = good(await call('/v1/ops', { method: 'POST', json: { ops: part.map(({ op, at, type, actor, data }) => ({ op, at, type, actor, data })) } }));
      await copy.kv.set('known', [...await known(), ...r.accepted]);
      if (r.rejected?.length) { const why = new Map(r.rejected.map((x) => [x.op, x.reason])); await copy.kv.set('refused', [...await refused(), ...part.filter((o) => why.has(o.op)).map((o) => ({ op: o.op, at: o.at, type: o.type, rejected: why.get(o.op) }))].slice(-200)); }
      const ok = new Set(r.accepted);
      sent += part.filter((o) => ok.has(o.op) && o.type === 'record').length;
    }
    return sent;
  }
  async function pushAudio() {
    let n = 0;
    for (const id of await unsentAudio()) {
      const a = await copy.kv.get(`audio:${link.site.id}:${id}`);
      const { upload } = good(await call('/v1/audio/start', { method: 'POST', json: { id, mime: a.mime, size: a.bytes.length } }));
      for (let from = 0; from < a.bytes.length; from += CHUNK) good(await call(`/v1/audio/chunk?from=${from}`, { method: 'PUT', body: a.bytes.slice(from, from + CHUNK), headers: { 'x-kc-upload': upload, 'content-type': 'application/octet-stream' }, timeout: 120000 }));
      await copy.kv.set('audioSent', [...((await copy.kv.get('audioSent')) || []), id]);
      n++;
    }
    return n;
  }
  async function pullOps() {
    let got = 0;
    for (let i = 0; i < 60; i++) {
      const r = good(await call(`/v1/ops?since=${link.since || 0}`));
      const have = new Set([...await known(), ...(await localOps()).map((o) => o.op)]), fresh = r.ops.filter((o) => !have.has(o.op));
      if (fresh.length) { await copy.repo.appendOps(link.site.id, fresh); await copy.state.incr(`chg:${link.site.id}`); }
      await copy.kv.set('known', [...new Set([...await known(), ...r.ops.map((o) => o.op)])]);
      await saveLink({ since: r.next });
      got += fresh.filter((o) => o.type === 'record').length;
      if (!r.more) break;
    }
    return got;
  }
  /**
   * 名簿を受け取り、この端末の記録を送り、ほかの端末の記録を受け取る。
   * quick … 自動の更新。名簿は10分に1回だけにして、通信とドライブの読み取りを減らす
   */
  async function exchange(actor, { quick = false } = {}) {
    if (!link) throw fail('unlinked', 'まだドライブにつないでいません。');
    if (busy) return busy;
    busy = (async () => {
      await open({ actor });
      const fresh = !quick || !link.roster || Date.now() - Date.parse(link.roster) > 10 * 60e3;
      const m = fresh ? await pullRoster() : await copy.kv.get('masters');
      if (fresh) await saveLink({ roster: new Date().toISOString() });
      const sent = await pushOps(), audio = await pushAudio(), got = await pullOps();
      await saveLink({ last: new Date().toISOString(), error: '' });
      return { sent, got, audio, residents: m.residents.length, staff: m.staff.filter((x) => x.active).length, site: link.site.name, refused: (await refused()).length, roster: fresh };
    })().catch(async (e) => { if (link) await saveLink({ error: e.code || 'server' }).catch(() => {}); throw e; }).finally(() => { busy = null; notify(); });
    return busy;
  }
  const register = async (b, label) => (await b.service.handle({ method: 'POST', path: '/v1/device/register', body: bytesOf({ admin_code: b.adminCode, label, site: (await b.repo.masters()).sites[0]?.site_id }) })).json?.device_token || '';

  async function wipe() {
    for (const k of await copy.kv.keys()) await copy.kv.del(k);
    link = null; remote = null;
    copy = await box(kvs[1], { practice: false });
    notify();
  }
  /**
   * はじめて「接続する」を押した時。管理コードか、管理者が出した8桁の登録番号で、この端末を登録してから受け取る。
   * 戻り値の device_token は、この端末の中で使う登録。拠点が替わるので、画面はログインからやり直す。
   */
  async function connect({ code, label, site, force = false }) {
    if (!driveApi) throw fail('config', 'この画面には、ドライブとのつなぎ先が設定されていません。');
    const text = String(code || '').normalize('NFKC').trim(), digits = /^\d{4}-?\d{4}$/.test(text);
    if (!text) throw fail('code', '管理コードか、登録番号を入れてください。', 400);
    const left = link ? (await info()).waiting : 0;
    if (left && !force) throw fail('waiting', `この端末に、まだ送っていない記録が${left}件あります。`, 409, { left });
    const keep = link; link = null; remote = null;
    let r;
    try { r = good(await call('/v1/device/register', { method: 'POST', json: { ...(digits ? { code: text } : { admin_code: text }), label, site }, auth: false })); } catch (e) { link = keep; throw e; }
    if (r.first) { link = keep; throw fail('first', 'ドライブの名簿がまだ空です。先に「01_名簿」に名簿を入れてください。'); }
    if (r.choose) { link = keep; return { choose: r.choose }; }
    await wipe();
    await saveLink({ device: r.device_token, site: r.site, label: r.label, since: 0 });
    // 登録番号は1回しか使えないので、電波が途切れても、やり直しができるように続けて試す
    const patient = async (job) => { for (let i = 0; ; i++) try { return await job(); } catch (e) { if (e.code !== 'offline' || i > 3) throw e; await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); } };
    try { if (!digits) await patient(() => open({ code: text })); const result = await patient(() => exchange()); return { ...result, device_token: await register(copy, label) }; } catch (e) { if (!link?.last) await wipe(); throw e; }
  }
  async function info() {
    if (!link) return { can: !!driveApi, on: false };
    const list = await unsent(), audio = await unsentAudio();
    return { can: !!driveApi, on: true, broken: !!link.broken, site: link.site.name, label: link.label, last: link.last || null, error: link.error || '', waiting: list.filter((o) => o.type !== 'audit').length + audio.length, refused: await refused(), admin: !!remote && remote.admin > Date.now() };
  }

  // ---------------------------------------------------------------- 画面からの呼び出しを振り分ける
  const patch = (json) => {
    if (!json?.features) return json;
    if (!link) return { ...json, features: { ...json.features, link: { on: false, can: !!driveApi } } };
    const f = link.features || {}, real = f.llm?.mode === 'real';
    return { ...json, features: { ...json.features, trial: false, drive: 'google', ...(real ? { llm: f.llm } : {}), ...(f.stt === 'gateway' ? { stt: 'gateway' } : {}), link: { on: true, can: true } } };
  };
  const query = (q) => { const s = new URLSearchParams(q || {}).toString(); return s ? `?${s}` : ''; };
  const pass = async (req) => call(req.path + query(req.query), { method: req.method, body: req.body, headers: Object.fromEntries(['content-type', 'x-kc-upload'].filter((k) => req.headers?.[k]).map((k) => [k, req.headers[k]])), timeout: 120000 });
  async function linked(req) {
    if (req.path === '/v1/auth/elevate') {
      // 管理の画面は、ドライブの中身を直接扱う。管理コードは中継サーバーで確かめる
      await open({ code: String(jsonOf(req.body).code || '') }); notify();
      return copy.service.handle({ ...req, body: bytesOf({ code: copy.adminCode }) });
    }
    if (req.path.startsWith('/v1/admin/')) {
      const mine = await copy.service.handle({ method: 'GET', path: '/v1/admin/people', headers: req.headers }); // この端末で管理の画面を開いている職員か
      if (mine.status !== 200) return mine;
      if (!remote || remote.admin < Date.now()) return { status: 403, json: { code: 'elevate', message: '管理コードを入れると使えます。' } };
      if (req.path === '/v1/admin/book-use') { await pushOps(); await pushAudio(); }
      const r = await pass(req);
      if (r.status < 300 && req.path === '/v1/admin/book-use') {
        const label = link.label;
        await wipe();
        await saveLink({ device: r.json.device_token, site: r.json.site, label, since: 0 });
        await exchange();
        return { ...r, json: { ...r.json, device_token: await register(copy, label) } };
      }
      if (r.status < 300 && (req.method !== 'GET' && /\/(?:people|photo|templates|reload)$/.test(req.path))) await pullRoster();
      if (r.status < 300 && /\/(?:llm-mode|stt-mode)$/.test(req.path)) await saveLink({ features: r.json.features });
      return { ...r, json: patch(r.json) };
    }
    const f = link.features || {};
    if ((f.llm?.mode === 'real' && /^\/v1\/ai\/(?:summarize|health)$/.test(req.path)) || (f.stt === 'gateway' && req.path === '/v1/ai/stt')) { await open(); return pass(req); }
    const out = await copy.service.handle(req);
    if (out.status === 404 && req.method === 'GET' && req.path.startsWith('/v1/audio/')) { await open(); return pass(req); }
    return { ...out, json: patch(out.json) };
  }
  async function handle(req) {
    if (!link) { const out = await practice.service.handle(req); return { ...out, json: patch(out.json) }; }
    try { return await linked(req); }
    catch (e) { return { status: e.status || 503, json: { code: e.code || 'server', message: e.message, ...(e.extra || {}) } }; }
  }
  return {
    handle, info, connect, exchange,
    /** 接続をやめ、名簿と記録の控えをこの端末から消す。ドライブの記録は残る。 */
    disconnect: wipe,
    /** この端末の中で使う登録。設定なしで始められるように、画面が自動で受け取る。 */
    enter: (label) => register(link ? copy : practice, label),
    /** 練習のデータを、最初の状態に戻す。 */
    reset: async () => { for (const k of await practice.kv.keys()) await practice.kv.del(k); },
  };
}
